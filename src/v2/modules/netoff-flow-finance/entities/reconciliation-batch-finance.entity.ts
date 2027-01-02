import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseReconciliationWebBatchEntity } from '@/v2/core/engines/reconciliation';

import type { FinanceWebDraftRow } from '../helpers/reconciliation-finance-web.types';

export type {
  ReconciliationBatchKind,
  ReconciliationBatchStatus,
} from '@/v2/core/engines/reconciliation';

/**
 * Một lần tải, upload hoặc hoàn tác file đối chiếu sao kê / sổ quỹ. Cột vòng đời lô nằm ở
 * `BaseReconciliationWebBatchEntity`; ở đây chỉ có phạm vi riêng (nguồn, tài khoản, kỳ).
 * Không xóa, chỉ đổi trạng thái.
 */
@Entity('reconciliation_batches_finance')
@Index('IDX_reconciliation_batches_finance_created', [
  'sourceType',
  'createdAt',
])
@Index('IDX_reconciliation_batches_finance_web', ['actorId', 'channel', 'kind'])
export class ReconciliationBatchFinance extends BaseReconciliationWebBatchEntity<FinanceWebDraftRow> {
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

  /** Chi nhánh đang chọn lúc mở phiên web; null = mọi chi nhánh. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;
}
