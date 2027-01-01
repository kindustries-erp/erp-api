import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { AbstractReconciliationQueryService } from '@/v2/core/engines/reconciliation';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { ReconciliationBatchFinance } from '../entities/reconciliation-batch-finance.entity';
import type { ReconExportSnapshot } from '../helpers/reconciliation-finance.types';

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

  /** Id dòng tiền mà lô đụng tới, để kiểm phạm vi chi nhánh. */
  entityIds(batch: ReconciliationBatchFinance): string[] {
    if (batch.kind === 'EXPORT') {
      const snapshot = batch.snapshot as unknown as ReconExportSnapshot;
      return Object.keys(snapshot.entities ?? {});
    }
    const rows = (batch.snapshot as { rows?: { entityId: string }[] }).rows;
    const changes = batch.changes as { entityId: string }[];
    return [...new Set([...(rows ?? []), ...changes].map((r) => r.entityId))];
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

  protected async actorNames(ids: string[]): Promise<Map<string, string>> {
    const users = await this.users.find({
      where: { id: In(ids) },
      select: { id: true, fullName: true, email: true },
    });
    return new Map(users.map((u) => [u.id, u.fullName || u.email]));
  }
}
