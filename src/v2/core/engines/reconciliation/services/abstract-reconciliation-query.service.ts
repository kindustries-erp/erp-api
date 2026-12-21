import { NotFoundException } from '@nestjs/common';
import type { Repository, SelectQueryBuilder } from 'typeorm';

import type { BaseReconciliationBatchEntity } from '../entities/base-reconciliation-batch.entity';

/** Cột nền của lịch sử; không có `changes` (jsonb lớn), đếm đã lưu ở `change_count`/`applied_count`. */
export const RECONCILIATION_HISTORY_COLUMNS = [
  'id',
  'kind',
  'status',
  'parentId',
  'fileName',
  'changeCount',
  'appliedCount',
  'actorId',
  'appliedAt',
  'createdAt',
] as const;

export interface ReconciliationPageQuery {
  page: number;
  limit: number;
}

/** Lô đã áp (hoặc đã hoàn tác) luôn tải được file kết quả: chưa lưu thì dựng khi tải. */
export const hasResultFile = (
  batch: Pick<BaseReconciliationBatchEntity, 'kind' | 'status'>,
) =>
  batch.kind === 'UPLOAD' &&
  (batch.status === 'APPLIED' || batch.status === 'REVERTED');

/**
 * Đọc lô và lịch sử. Module kế thừa, cài `actorNames` và mở rộng `toItem` với cột phạm vi riêng
 * (kỳ, tài khoản, chi nhánh...). Cột phạm vi cần cho lịch sử thì truyền qua `extraColumns`.
 */
export abstract class AbstractReconciliationQueryService<
  T extends BaseReconciliationBatchEntity,
> {
  protected constructor(protected readonly batches: Repository<T>) {}

  /** Tên hiển thị của người thao tác theo id. */
  protected abstract actorNames(ids: string[]): Promise<Map<string, string>>;

  protected toItem(batch: T, names: Map<string, string>) {
    return {
      id: batch.id,
      kind: batch.kind,
      status: batch.status,
      parentId: batch.parentId,
      fileName: batch.fileName,
      changeCount: batch.changeCount ?? 0,
      appliedCount: batch.appliedCount ?? 0,
      hasResultFile: hasResultFile(batch),
      actorName: names.get(batch.actorId ?? '') || null,
      appliedAt: batch.appliedAt,
      createdAt: batch.createdAt,
    };
  }

  async require(id: string): Promise<T> {
    const batch = await this.batches.findOne({ where: { id } as never });
    if (!batch) throw new NotFoundException('Không tìm thấy lô đối chiếu');
    return batch;
  }

  /** Một trang lịch sử, mới nhất trước. `qb` đã có điều kiện lọc riêng của module. */
  protected async page(
    qb: SelectQueryBuilder<T>,
    query: ReconciliationPageQuery,
    extraColumns: string[] = [],
  ) {
    const alias = qb.alias;
    const [rows, total] = await qb
      .select(
        [...RECONCILIATION_HISTORY_COLUMNS, ...extraColumns].map(
          (c) => `${alias}.${c}`,
        ),
      )
      .orderBy(`${alias}.createdAt`, 'DESC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit)
      .getManyAndCount();
    const names = await this.namesOf(rows);
    return {
      items: rows.map((row) => this.toItem(row, names)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async detail(batch: T) {
    const names = await this.namesOf([batch]);
    const errors = (batch.snapshot as { errors?: unknown[] })?.errors ?? [];
    return { ...this.toItem(batch, names), changes: batch.changes, errors };
  }

  private namesOf(rows: T[]): Promise<Map<string, string>> {
    const ids = [
      ...new Set(rows.map((r) => r.actorId).filter(Boolean)),
    ] as string[];
    return ids.length ? this.actorNames(ids) : Promise.resolve(new Map());
  }
}
