import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  Between,
  LessThan,
  type Repository,
  type SelectQueryBuilder,
} from 'typeorm';

import {
  compareReconciliationSteps,
  type ReconCompareEntry,
} from '../engines/reconciliation-compare.engine';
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

const NOT_APPLIED = 'Chỉ so sánh được các lần đã ghi';
/** Số lần ghi gần nhất được dò để tìm lần liền trước cùng phạm vi. */
const PREVIOUS_LOOKBACK = 500;

export interface ReconciliationCompareScope<T> {
  /** Hai lô cùng nguồn và có phần chung (kỳ hoặc phiếu). */
  overlaps: (x: T, y: T) => boolean;
  /** Các cột `overlaps` cần đọc. */
  columns: (keyof T & string)[];
  toEntries: (batch: T) => ReconCompareEntry[];
  /** Điều kiện SQL thêm cho các lô cùng nguồn. */
  where?: Record<string, unknown>;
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

  /**
   * So số liệu sau hai lần ghi, cộng dồn các lần ở giữa cùng phạm vi. Truyền theo thứ tự nào cũng được:
   * `from` luôn là lần cũ hơn. Không truyền `other` thì so với lần ghi liền trước.
   */
  protected async compareBatches(
    b: T,
    other: T | null,
    scope: ReconciliationCompareScope<T>,
  ) {
    if (!b.appliedAt) throw new BadRequestException(NOT_APPLIED);
    const a = other ?? (await this.previousBatch(b, b.appliedAt, scope));
    if (!a.appliedAt) throw new BadRequestException(NOT_APPLIED);
    if (a.id === b.id) {
      throw new BadRequestException('Chọn hai lần ghi khác nhau để so sánh');
    }
    if (!scope.overlaps(a, b)) {
      throw new BadRequestException(
        'Hai lần ghi không có phần chung để so sánh',
      );
    }
    const [from, to] =
      a.appliedAt.getTime() <= b.appliedAt.getTime() ? [a, b] : [b, a];
    const applied = await this.batches.find({
      where: {
        ...scope.where,
        appliedAt: Between(from.appliedAt, to.appliedAt),
      } as never,
      order: { appliedAt: 'ASC' } as never,
    });
    const between = applied.filter(
      (x) =>
        x.id !== from.id &&
        x.id !== to.id &&
        (scope.overlaps(x, from) || scope.overlaps(x, to)),
    );
    const batches = [from, ...between, to];
    const names = await this.namesOf(batches);
    return {
      from: this.toItem(from, names),
      to: this.toItem(to, names),
      /** Mọi lần ghi đã cộng dồn, cũ trước mới sau, gồm cả hai đầu. */
      batches: batches.map((x) => this.toItem(x, names)),
      rows: compareReconciliationSteps(
        batches.map((x) => ({ batchId: x.id, entries: scope.toEntries(x) })),
      ),
    };
  }

  /** Lần ghi gần nhất trước `batch` cùng phạm vi; dò trước trên các cột phạm vi để không đọc `changes` của mọi lô. */
  private async previousBatch(
    batch: T,
    appliedAt: Date,
    scope: ReconciliationCompareScope<T>,
  ): Promise<T> {
    const earlier = await this.batches.find({
      select: ['id', ...scope.columns] as never,
      where: { ...scope.where, appliedAt: LessThan(appliedAt) } as never,
      order: { appliedAt: 'DESC' } as never,
      take: PREVIOUS_LOOKBACK,
    });
    const found = earlier.find((x) => scope.overlaps(x, batch));
    if (!found) {
      throw new NotFoundException(
        'Chưa có lần ghi nào trước đó cùng phạm vi để so sánh',
      );
    }
    return this.require(found.id);
  }

  private namesOf(rows: T[]): Promise<Map<string, string>> {
    const ids = [
      ...new Set(rows.map((r) => r.actorId).filter(Boolean)),
    ] as string[];
    return ids.length ? this.actorNames(ids) : Promise.resolve(new Map());
  }
}
