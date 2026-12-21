import { ConflictException, NotFoundException } from '@nestjs/common';
import { Not, type EntityManager, type EntityTarget } from 'typeorm';

import {
  countApplied,
  type ReconciliationStoredChange,
} from '../contracts/reconciliation-batch.contract';
import type { BaseReconciliationBatchEntity } from '../entities/base-reconciliation-batch.entity';

/** Trạng thái lô UPLOAD mà một thao tác đòi hỏi. */
export type ReconciliationLockStatus = 'PREVIEWED' | 'APPLIED';

export const RECONCILIATION_LOCK_MESSAGES: Record<
  ReconciliationLockStatus,
  string
> = {
  PREVIEWED: 'Lô này đã được áp dụng, hoàn tác hoặc bỏ',
  APPLIED: 'Chỉ hoàn tác được lô đã áp dụng',
};

/** Cột đếm cho lô mới tạo từ danh sách thay đổi. */
export const withCounts = (changes: readonly unknown[]) => ({
  changeCount: changes.length,
  appliedCount: countApplied(changes),
});

/**
 * Vòng đời lô đối chiếu, dùng chung cho mọi module. Không tự mở transaction:
 * mọi hàm nhận `manager` của lệnh đang chạy (`AbstractFlow.run` ở module).
 * Module kế thừa và truyền entity của bảng lô (`reconciliation_batches_<biến thể>`).
 */
export abstract class AbstractReconciliationBatchService<
  T extends BaseReconciliationBatchEntity,
> {
  protected constructor(protected readonly entity: EntityTarget<T>) {}

  protected repo(manager: EntityManager) {
    return manager.getRepository<T>(this.entity);
  }

  /** Khóa lô UPLOAD (`pessimistic_write`) và kiểm trạng thái. */
  async lock(
    manager: EntityManager,
    id: string,
    status: ReconciliationLockStatus,
  ): Promise<T> {
    const batch = await this.repo(manager).findOne({
      where: { id, kind: 'UPLOAD' } as never,
      lock: { mode: 'pessimistic_write' },
    });
    if (!batch) throw new NotFoundException('Không tìm thấy lô đối chiếu');
    if (batch.status !== status) {
      throw new ConflictException(RECONCILIATION_LOCK_MESSAGES[status]);
    }
    return batch;
  }

  /** Bỏ lô UPLOAD chưa áp: không ghi nghiệp vụ, chỉ đổi trạng thái. */
  async discard(manager: EntityManager, id: string): Promise<T> {
    const batch = await this.lock(manager, id, 'PREVIEWED');
    await this.repo(manager).update(batch.id, {
      status: 'DISCARDED',
    } as never);
    batch.status = 'DISCARDED';
    return batch;
  }

  /**
   * Các lô UPLOAD chờ khác của cùng file xuất thành Đã bỏ. Gọi khi upload hoặc áp một lô:
   * số liệu đã đổi nên lô cũ dễ ghi trùng.
   */
  async discardSiblings(
    manager: EntityManager,
    batch: Pick<T, 'id' | 'parentId'>,
  ): Promise<void> {
    if (!batch.parentId) return;
    await this.repo(manager).update(
      {
        kind: 'UPLOAD',
        status: 'PREVIEWED',
        parentId: batch.parentId,
        id: Not(batch.id),
      } as never,
      { status: 'DISCARDED' } as never,
    );
  }

  /**
   * Đánh dấu lô đã áp: mỗi thay đổi có `applied`, ghi cột đếm và thời điểm.
   * `merge` cho module ghi thêm kết quả vào từng thay đổi (vd. id phiếu đã tạo).
   */
  async markApplied<C extends ReconciliationStoredChange>(
    manager: EntityManager,
    batch: T,
    all: C[],
    wanted: ReadonlySet<string>,
    merge: (change: C) => Partial<C> = () => ({}),
  ): Promise<C[]> {
    const changes = all.map((c) => ({
      ...c,
      ...merge(c),
      applied: wanted.has(c.id),
    }));
    const patch = {
      status: 'APPLIED',
      appliedAt: new Date(),
      changes,
      ...withCounts(changes),
    };
    await this.repo(manager).update(batch.id, patch as never);
    Object.assign(batch, patch);
    return changes;
  }

  async markReverted(manager: EntityManager, batch: T): Promise<void> {
    await this.repo(manager).update(batch.id, {
      status: 'REVERTED',
    } as never);
    batch.status = 'REVERTED';
  }

  /**
   * Lô REVERT ghi lại một lần hoàn tác (luôn APPLIED). `scope` là cột phạm vi riêng của module
   * (kỳ, tài khoản, chi nhánh, PDV...), chép từ lô gốc.
   */
  async createRevert(
    manager: EntityManager,
    batch: T,
    changes: unknown[],
    actorId: string | null,
    scope: Partial<T>,
  ): Promise<T> {
    const repo = this.repo(manager);
    const row = repo.create({
      ...scope,
      kind: 'REVERT',
      status: 'APPLIED',
      parentId: batch.id,
      snapshot: {},
      changes,
      changeCount: changes.length,
      appliedCount: changes.length,
      actorId,
      appliedAt: new Date(),
    } as never) as unknown as T;
    return repo.save(row);
  }
}
