import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import {
  BaseReconciliationWebBatchEntity,
  type ReconciliationBatchKind,
  type ReconciliationBatchStatus,
  type ReconciliationChannel,
} from '@/v2/core/engines/reconciliation';

import type { WebDraftRow } from '../helpers/reconciliation-garage-web-draft.rules';

/** Kiểu lô dùng chung của core; giữ tên cũ cho code garage đang dùng. */
export type ReconciliationGarageBatchKind = ReconciliationBatchKind;
export type ReconciliationGarageBatchStatus = ReconciliationBatchStatus;
export type ReconciliationGarageChannel = ReconciliationChannel;

/**
 * Một lần tải, upload hoặc hoàn tác file đối chiếu thu chi phiếu dịch vụ. Cột vòng đời lô nằm ở
 * `BaseReconciliationWebBatchEntity`; ở đây chỉ có cột phạm vi riêng (chi nhánh, kỳ, PDV).
 * Không xóa, chỉ đổi trạng thái; ngoại lệ: lô vừa tạo mà lưu file lỗi thì bị xóa ngay.
 * Index GIN `IDX_reconciliation_batches_garage_case_ids` do migration tạo (TypeORM không khai được GIN).
 */
@Entity('reconciliation_batches_garage')
@Index('IDX_reconciliation_batches_garage_created', ['createdAt'])
@Index('IDX_reconciliation_batches_garage_parent', ['parentId'])
@Index('IDX_reconciliation_batches_garage_web', ['actorId', 'channel', 'kind'])
export class ReconciliationBatchGarage extends BaseReconciliationWebBatchEntity<WebDraftRow> {
  @ManyToOne(() => ReconciliationBatchGarage, { nullable: true })
  @JoinColumn({
    name: 'parent_id',
    foreignKeyConstraintName: 'FK_reconciliation_batches_garage_parent',
  })
  parent?: ReconciliationBatchGarage | null;

  /** Chi nhánh của lô; null = mọi chi nhánh người dùng được xem. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  /** Kỳ của file; null khi xuất cho một PDV. */
  @Column({ type: 'date', name: 'date_from', nullable: true })
  dateFrom: string | null;

  @Column({ type: 'date', name: 'date_to', nullable: true })
  dateTo: string | null;

  /** Các PDV nằm trong file. */
  @Column({ type: 'jsonb', name: 'case_ids', default: () => "'[]'" })
  caseIds: string[];
}
