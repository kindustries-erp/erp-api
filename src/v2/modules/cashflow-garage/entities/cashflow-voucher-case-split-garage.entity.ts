import { Column, Entity, Index } from 'typeorm';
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

  @Column({ type: 'numeric', precision: 18, scale: 2 })
  amount: string;

  @Column({ type: 'int', name: 'sort_order', default: 0 })
  sortOrder: number;
}
