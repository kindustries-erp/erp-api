import { Column, Entity, Index } from 'typeorm';
import type { VoucherDebtLine } from '../helpers/voucher-debt-lines.rules';
import { CoreSoftDeletableEntity } from '@/v2/core/platform/base/entities/core-soft-deletable.entity';

/**
 * Một dòng cấn trừ của phiếu thu chi garage vào một phiếu dịch vụ. Phiếu không có dòng nào thì
 * toàn bộ số tiền cấn vào `case_id` của phiếu (như trước). Tổng các dòng ≤ số tiền phiếu.
 */
@Entity('cashflow_voucher_case_splits_garage')
@Index(
  'UQ_cashflow_voucher_case_splits_garage_voucher_case',
  ['voucherId', 'caseId'],
  { unique: true, where: '"is_deleted" = false' },
)
export class CashflowVoucherCaseSplitGarage extends CoreSoftDeletableEntity {
  @Column({ type: 'uuid', name: 'voucher_id' })
  voucherId: string;

  @Index('IDX_cashflow_voucher_case_splits_garage_case')
  @Column({ type: 'uuid', name: 'case_id' })
  caseId: string;

  /** Phần trừ công nợ; bằng 0 khi dòng chỉ có tiền khác. */
  @Column({ type: 'numeric', precision: 18, scale: 2 })
  amount: string;

  /** Tiền khác của phiếu dịch vụ này: gắn phiếu nhưng không trừ công nợ. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'other_amount',
    default: 0,
  })
  otherAmount: string;

  @Column({ type: 'varchar', length: 500, name: 'other_note', nullable: true })
  otherNote?: string | null;

  /** Khoản nợ người dùng đã chọn, tổng = `amount`; null = hệ thống tự chia. */
  @Column({ type: 'jsonb', name: 'debt_lines', nullable: true })
  debtLines?: VoucherDebtLine[] | null;

  @Column({ type: 'int', name: 'sort_order', default: 0 })
  sortOrder: number;
}
