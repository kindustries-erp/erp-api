import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { AbstractReconciliationQueryService } from '@/v2/core/engines/reconciliation';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { toGarageCompareEntries } from '../helpers/reconciliation-garage-compare.helper';
import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';

export interface ReconciliationGarageHistoryQuery {
  page: number;
  limit: number;
  /** Chỉ lô có PDV này (mở từ drawer một PDV). */
  caseId: string | null;
}

/** Đọc lô đối chiếu PDV và lịch sử (lịch sử không đọc `changes`). */
@Injectable()
export class ReconciliationGarageQueryService extends AbstractReconciliationQueryService<ReconciliationBatchGarage> {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    batches: Repository<ReconciliationBatchGarage>,
    @InjectRepository(UsersManagement)
    private readonly users: Repository<UsersManagement>,
  ) {
    super(batches);
  }

  protected toItem(
    batch: ReconciliationBatchGarage,
    names: Map<string, string>,
  ) {
    const item = super.toItem(batch, names);
    return {
      ...item,
      channel: batch.channel,
      // Lô làm trên web không có file để tải.
      hasResultFile: item.hasResultFile && batch.channel !== 'WEB',
      branchId: batch.branchId,
      dateFrom: batch.dateFrom,
      dateTo: batch.dateTo,
      caseCount: batch.caseIds?.length ?? 0,
    };
  }

  history(query: ReconciliationGarageHistoryQuery) {
    // Lần chỉ tải file không ghi gì nên bỏ. Trên web chỉ lần ghi mới vào lịch sử: nháp và Kiểm tra là việc riêng của người làm.
    const qb = this.batches
      .createQueryBuilder('b')
      .where(
        "(b.channel <> 'WEB' OR b.status NOT IN ('PREVIEWED', 'DISCARDED')) AND b.kind <> 'EXPORT'",
      );
    if (query.caseId) {
      qb.andWhere('b.caseIds @> CAST(:caseIds AS jsonb)', {
        caseIds: JSON.stringify([query.caseId]),
      });
    }
    return this.page(qb, query, [
      'branchId',
      'dateFrom',
      'dateTo',
      'caseIds',
      'channel',
    ]);
  }

  /** So hai lần ghi có chung ít nhất một phiếu dịch vụ (mọi lô đều lưu danh sách phiếu). */
  compare(
    to: ReconciliationBatchGarage,
    from: ReconciliationBatchGarage | null,
  ) {
    const casesOf = new Map<string, Set<string>>();
    const cases = (batch: ReconciliationBatchGarage) => {
      const known = casesOf.get(batch.id) ?? new Set(batch.caseIds ?? []);
      casesOf.set(batch.id, known);
      return known;
    };
    return this.compareBatches(to, from, {
      columns: ['caseIds'],
      toEntries: toGarageCompareEntries,
      overlaps: (x, y) => [...cases(x)].some((id) => cases(y).has(id)),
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
