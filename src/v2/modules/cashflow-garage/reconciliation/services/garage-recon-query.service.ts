import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { ReconciliationBatchGarage } from '../entities/reconciliation-batch-garage.entity';

export interface GarageReconHistoryQuery {
  page: number;
  limit: number;
  /** Chỉ lô có PDV này (mở từ drawer một PDV). */
  caseId: string | null;
}

export function toGarageReconBatchItem(
  batch: ReconciliationBatchGarage,
  actorNames: Map<string, string>,
) {
  return {
    id: batch.id,
    kind: batch.kind,
    status: batch.status,
    parentId: batch.parentId,
    branchId: batch.branchId,
    dateFrom: batch.dateFrom,
    dateTo: batch.dateTo,
    caseCount: batch.caseIds?.length ?? 0,
    fileName: batch.fileName,
    changeCount: batch.changes?.length ?? 0,
    /** Số thay đổi đã áp (lô upload đã áp hoặc đã hoàn tác). */
    appliedCount: ((batch.changes ?? []) as { applied?: boolean }[]).filter(
      (c) => c.applied,
    ).length,
    /** Lô đã áp luôn tải được file kết quả (chưa lưu thì dựng khi tải). */
    hasResultFile:
      batch.kind === 'UPLOAD' &&
      (batch.status === 'APPLIED' || batch.status === 'REVERTED'),
    actorName: actorNames.get(batch.actorId ?? '') || null,
    appliedAt: batch.appliedAt,
    createdAt: batch.createdAt,
  };
}

/** Đọc lô đối chiếu PDV và lịch sử. */
@Injectable()
export class GarageReconQueryService {
  constructor(
    @InjectRepository(ReconciliationBatchGarage)
    private readonly batches: Repository<ReconciliationBatchGarage>,
    @InjectRepository(UsersManagement)
    private readonly users: Repository<UsersManagement>,
  ) {}

  /** Lô theo id (không lọc chi nhánh). */
  async require(id: string): Promise<ReconciliationBatchGarage> {
    const batch = await this.batches.findOne({ where: { id } });
    if (!batch) {
      throw new NotFoundException('Không tìm thấy lô đối chiếu');
    }
    return batch;
  }

  async history(query: GarageReconHistoryQuery) {
    const qb = this.batches
      .createQueryBuilder('b')
      .select([
        'b.id',
        'b.kind',
        'b.status',
        'b.parentId',
        'b.branchId',
        'b.dateFrom',
        'b.dateTo',
        'b.caseIds',
        'b.fileName',
        'b.changes',
        'b.actorId',
        'b.appliedAt',
        'b.createdAt',
      ])
      .orderBy('b.createdAt', 'DESC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);
    if (query.caseId) {
      qb.andWhere('b.caseIds @> CAST(:caseIds AS jsonb)', {
        caseIds: JSON.stringify([query.caseId]),
      });
    }
    const [rows, total] = await qb.getManyAndCount();
    const names = await this.actorNames(rows);
    return {
      items: rows.map((row) => toGarageReconBatchItem(row, names)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async detail(batch: ReconciliationBatchGarage) {
    const names = await this.actorNames([batch]);
    const errors = (batch.snapshot as { errors?: unknown[] }).errors ?? [];
    return {
      ...toGarageReconBatchItem(batch, names),
      changes: batch.changes,
      errors,
    };
  }

  private async actorNames(
    rows: ReconciliationBatchGarage[],
  ): Promise<Map<string, string>> {
    const ids = [
      ...new Set(rows.map((r) => r.actorId).filter(Boolean)),
    ] as string[];
    if (!ids.length) return new Map();
    const users = await this.users.find({
      where: { id: In(ids) },
      select: { id: true, fullName: true, email: true },
    });
    return new Map(users.map((u) => [u.id, u.fullName || u.email]));
  }
}
