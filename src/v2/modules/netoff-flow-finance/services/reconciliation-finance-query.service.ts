import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { AbstractReconciliationQueryService } from '@/v2/core/engines/reconciliation';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { toFinanceCompareEntries } from '../helpers/reconciliation-finance-compare.helper';
import { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';

/** Đọc lô đối chiếu sao kê và lịch sử (lịch sử không đọc `changes`). */
@Injectable()
export class ReconciliationFinanceQueryService extends AbstractReconciliationQueryService<ReconciliationBatchFinance> {
  constructor(
    @InjectRepository(ReconciliationBatchFinance)
    batches: Repository<ReconciliationBatchFinance>,
    @InjectRepository(UsersManagement)
    private readonly users: Repository<UsersManagement>,
  ) {
    super(batches);
  }

  protected toItem(
    batch: ReconciliationBatchFinance,
    names: Map<string, string>,
  ) {
    const item = super.toItem(batch, names);
    return {
      ...item,
      channel: batch.channel,
      // Lô làm trên web không có file gốc nên không có file kết quả.
      hasResultFile: item.hasResultFile && batch.channel !== 'WEB',
      sourceType: batch.sourceType,
      accountId: batch.accountId,
      dateFrom: batch.dateFrom,
      dateTo: batch.dateTo,
    };
  }

  history(sourceTypes: ('BANK' | 'CASH')[], page: number, limit: number) {
    const qb = this.batches
      .createQueryBuilder('b')
      .where('b.sourceType IN (:...sourceTypes)', { sourceTypes })
      // Phiên web đang mở và lô web chưa ghi không phải lịch sử.
      .andWhere(
        "(b.channel <> 'WEB' OR (b.kind <> 'EXPORT' AND b.status NOT IN ('PREVIEWED', 'DISCARDED')))",
      );
    return this.page(qb, { page, limit }, [
      'channel',
      'sourceType',
      'accountId',
      'dateFrom',
      'dateTo',
    ]);
  }

  /** So hai lần ghi cùng nguồn, cùng tài khoản, có kỳ giao nhau. */
  compare(
    to: ReconciliationBatchFinance,
    from: ReconciliationBatchFinance | null,
  ) {
    return this.compareBatches(to, from, {
      where: { sourceType: to.sourceType },
      columns: ['sourceType', 'accountId', 'dateFrom', 'dateTo'],
      toEntries: toFinanceCompareEntries,
      overlaps: (x, y) =>
        x.sourceType === y.sourceType &&
        (!x.accountId || !y.accountId || x.accountId === y.accountId) &&
        x.dateFrom <= y.dateTo &&
        y.dateFrom <= x.dateTo,
    });
  }

  protected async actorNames(ids: string[]): Promise<Map<string, string>> {
    const users = await this.users.find({
      where: { id: In(ids) },
      select: { id: true, fullName: true, email: true },
    });
    return new Map(users.map((u) => [u.id, u.fullName || u.email]));
  }
}
