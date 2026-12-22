import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseReconciliationBatchEntity } from '@/v2/core/engines/reconciliation';

export type {
  ReconciliationBatchKind,
  ReconciliationBatchStatus,
} from '@/v2/core/engines/reconciliation';

/**
 * Một lần tải, upload hoặc hoàn tác file đối chiếu sao kê / sổ quỹ. Cột vòng đời lô nằm ở
 * `BaseReconciliationBatchEntity`; ở đây chỉ có phạm vi riêng (nguồn, tài khoản, kỳ).
 * Không xóa, chỉ đổi trạng thái.
 */
@Entity('reconciliation_batches_finance')
@Index('IDX_reconciliation_batches_finance_created', [
  'sourceType',
  'createdAt',
])
export class ReconciliationBatchFinance extends BaseReconciliationBatchEntity {
  @ManyToOne(() => ReconciliationBatchFinance, { nullable: true })
  @JoinColumn({
    name: 'parent_id',
    foreignKeyConstraintName: 'FK_reconciliation_batches_finance_parent',
  })
  parent?: ReconciliationBatchFinance | null;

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
}
