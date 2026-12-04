import { Column, Entity, Index } from 'typeorm';
import { BaseCashflowVoucherEntity } from '@/v2/core/cashflow-vouchers-core/entities/base-cashflow-voucher.entity';

/** Phiếu thu chi garage (v2). Phân bổ vào công nợ đi qua orchestrator `debts-flow-garage`. */
@Entity('cashflow_vouchers_garage')
@Index('IDX_cashflow_vouchers_garage_branch_date', [
  'branchExternalId',
  'transDate',
])
export class CashflowVoucherGarage extends BaseCashflowVoucherEntity {
  /** Thông tin chuyển khoản dựng VietQR, cùng cột với phiếu V1 (`kgara_cashflow_vouchers.qr_*`). */
  @Column({ type: 'uuid', name: 'qr_company_account_id', nullable: true })
  qrCompanyAccountId?: string | null;

  @Column({ type: 'varchar', length: 10, name: 'qr_bank_bin', nullable: true })
  qrBankBin?: string | null;

  @Column({ type: 'varchar', length: 50, name: 'qr_bank_code', nullable: true })
  qrBankCode?: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'qr_account_number',
    nullable: true,
  })
  qrAccountNumber?: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'qr_account_name',
    nullable: true,
  })
  qrAccountName?: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'qr_transfer_content',
    nullable: true,
  })
  qrTransferContent?: string | null;
}
