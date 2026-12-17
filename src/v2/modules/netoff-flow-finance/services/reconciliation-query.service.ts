import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { ReconciliationBatch } from '../entities/reconciliation-batch.entity';
import { toReconBatchItem } from '../helpers/reconciliation.mapper';
import type { ReconExportSnapshot } from '../helpers/reconciliation.types';

/** Đọc lô đối chiếu và lịch sử. */
@Injectable()
export class ReconciliationQueryService {
  constructor(
    @InjectRepository(ReconciliationBatch)
    private readonly batches: Repository<ReconciliationBatch>,
    @InjectRepository(UsersManagement)
    private readonly users: Repository<UsersManagement>,
  ) {}

  async require(id: string): Promise<ReconciliationBatch> {
    const batch = await this.batches.findOne({ where: { id } });
    if (!batch) throw new NotFoundException('Không tìm thấy lô đối chiếu');
    return batch;
  }

  /** Id dòng tiền mà lô đụng tới, để kiểm phạm vi chi nhánh. */
  entityIds(batch: ReconciliationBatch): string[] {
    if (batch.kind === 'EXPORT') {
      const snapshot = batch.snapshot as unknown as ReconExportSnapshot;
      return Object.keys(snapshot.entities ?? {});
    }
    const rows = (batch.snapshot as { rows?: { entityId: string }[] }).rows;
    const changes = batch.changes as { entityId: string }[];
    return [...new Set([...(rows ?? []), ...changes].map((r) => r.entityId))];
  }

  async history(sourceTypes: ('BANK' | 'CASH')[], page: number, limit: number) {
    const [rows, total] = await this.batches.findAndCount({
      where: { sourceType: In(sourceTypes) },
      select: {
        id: true,
        kind: true,
        status: true,
        parentId: true,
        sourceType: true,
        accountId: true,
        dateFrom: true,
        dateTo: true,
        fileName: true,
        changes: true,
        actorId: true,
        appliedAt: true,
        createdAt: true,
      },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const names = await this.actorNames(rows);
    return {
      items: rows.map((row) => toReconBatchItem(row, names)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async detail(batch: ReconciliationBatch) {
    const names = await this.actorNames([batch]);
    const errors = (batch.snapshot as { errors?: unknown[] }).errors ?? [];
    return {
      ...toReconBatchItem(batch, names),
      changes: batch.changes,
      errors,
    };
  }

  private async actorNames(
    rows: ReconciliationBatch[],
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
