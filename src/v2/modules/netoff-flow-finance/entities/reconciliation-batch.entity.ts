import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';

export type ReconciliationBatchKind = 'EXPORT' | 'UPLOAD' | 'REVERT';
export type ReconciliationBatchStatus =
  | 'EXPORTED'
  | 'PREVIEWED'
  | 'APPLIED'
  | 'REVERTED';

/** Một lần tải, upload hoặc hoàn tác file đối chiếu. Không xóa, chỉ đổi trạng thái. */
@Entity('finance_reconciliation_batches')
@Index('IDX_finance_reconciliation_batches_created', [
  'sourceType',
  'createdAt',
])
export class ReconciliationBatch extends CoreAuditedEntity {
  @Column({ type: 'varchar', length: 10 })
  kind: ReconciliationBatchKind;

  @Column({ type: 'varchar', length: 10 })
  status: ReconciliationBatchStatus;

  @Column({ type: 'uuid', name: 'parent_id', nullable: true })
  parentId: string | null;

  @ManyToOne(() => ReconciliationBatch, { nullable: true })
  @JoinColumn({
    name: 'parent_id',
    foreignKeyConstraintName: 'FK_finance_reconciliation_batches_parent',
  })
  parent?: ReconciliationBatch | null;

  /** BANK hoặc CASH. */
  @Column({ type: 'varchar', length: 10, name: 'source_type' })
  sourceType: 'BANK' | 'CASH';

  /** Tài khoản ngân hàng hoặc sổ quỹ; null = mọi tài khoản của nguồn. */
  @Column({ type: 'uuid', name: 'account_id', nullable: true })
  accountId: string | null;

  @Column({ type: 'date', name: 'date_from' })
  dateFrom: string;

  @Column({ type: 'date', name: 'date_to' })
  dateTo: string;

  @Column({ type: 'varchar', length: 255, name: 'file_name', nullable: true })
  fileName: string | null;

  @Column({ type: 'uuid', name: 'file_attachment_id', nullable: true })
  fileAttachmentId: string | null;

  /** EXPORT: ảnh chụp số liệu và bảng nhãn → id. UPLOAD: các dòng đọc được. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  snapshot: Record<string, unknown>;

  /** Danh sách thay đổi trước → sau. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  changes: unknown[];

  @Column({ type: 'varchar', length: 64, name: 'actor_id', nullable: true })
  actorId: string | null;

  @Column({ type: 'timestamptz', name: 'applied_at', nullable: true })
  appliedAt: Date | null;
}
