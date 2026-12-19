import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';

export type GarageReconBatchKind = 'EXPORT' | 'UPLOAD' | 'REVERT';
export type GarageReconBatchStatus =
  | 'EXPORTED'
  | 'PREVIEWED'
  | 'APPLIED'
  | 'REVERTED'
  /** Lô upload chưa áp, bị bỏ (tay hoặc khi có lô khác cùng file xuất được upload/áp). */
  | 'DISCARDED';

/**
 * Một lần tải, upload hoặc hoàn tác file đối chiếu thu chi phiếu dịch vụ. Không xóa, chỉ đổi trạng thái;
 * ngoại lệ: lô vừa tạo mà lưu file lỗi thì bị xóa ngay (bù trừ, chưa từng trả về người dùng).
 */
@Entity('reconciliation_batches_garage')
@Index('IDX_reconciliation_batches_garage_created', ['createdAt'])
@Index('IDX_reconciliation_batches_garage_parent', ['parentId'])
export class ReconciliationBatchGarage extends CoreAuditedEntity {
  @Column({ type: 'varchar', length: 10 })
  kind: GarageReconBatchKind;

  @Column({ type: 'varchar', length: 10 })
  status: GarageReconBatchStatus;

  @Column({ type: 'uuid', name: 'parent_id', nullable: true })
  parentId: string | null;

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

  @Column({ type: 'varchar', length: 255, name: 'file_name', nullable: true })
  fileName: string | null;

  @Column({ type: 'uuid', name: 'file_attachment_id', nullable: true })
  fileAttachmentId: string | null;

  /** EXPORT: ảnh chụp phiếu theo PDV. UPLOAD: các dòng đọc được. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  snapshot: Record<string, unknown>;

  /** Danh sách thay đổi; dòng tạo phiếu ghi thêm `voucherId` sau khi áp dụng. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  changes: unknown[];

  @Column({ type: 'varchar', length: 64, name: 'actor_id', nullable: true })
  actorId: string | null;

  @Column({ type: 'timestamptz', name: 'applied_at', nullable: true })
  appliedAt: Date | null;
}
