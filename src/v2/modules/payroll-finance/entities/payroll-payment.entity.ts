import { Column, Entity, Unique } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import { MONEY_COLUMN } from './money.column';

/** Một phần tiền của phiếu chi trả cho một dòng lương đã chốt (nhiều - nhiều). */
@Entity('payroll_payments_finance')
@Unique('ux_payroll_payments_line_voucher', ['lineId', 'voucherId'])
export class PayrollPayment extends CoreAuditedEntity {
  @Column({ name: 'line_id', type: 'uuid' })
  lineId: string;

  @Column({ name: 'branch_id', type: 'uuid' })
  branchId: string;

  @Column({ name: 'voucher_id', type: 'uuid' })
  voucherId: string;

  @Column({ name: 'amount', ...MONEY_COLUMN })
  amount: number;

  @Column({ name: 'matched_by', type: 'uuid', nullable: true })
  matchedBy: string | null;
}
