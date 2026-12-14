import { Column, Entity, Index } from 'typeorm';
import { BaseCashflowVoucherEntity } from '@/v2/core/cashflow-vouchers-core/entities/base-cashflow-voucher.entity';

/** Phiếu thu chi garage (v2). Phân bổ vào công nợ đi qua orchestrator `debts-flow-garage`. */
@Entity('cashflow_vouchers_garage')
@Index('IDX_cashflow_vouchers_garage_branch_date', [
  'branchExternalId',
  'transDate',
])
export class CashflowVoucherGarage extends BaseCashflowVoucherEntity {
  /** Đơn vị KGara (nguồn sync); null với chứng từ nhập ở ERP. Lọc chi nhánh dùng `branchId`. */
  @Index()
  @Column({
    type: 'varchar',
    length: 100,
    name: 'branch_external_id',
    nullable: true,
  })
  branchExternalId: string | null;

  @Index()
  @Column({ type: 'uuid', name: 'case_id', nullable: true })
  caseId?: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'license_plate',
    nullable: true,
  })
  licensePlate?: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'payment_content',
    nullable: true,
  })
  paymentContent?: string | null;

  /** Bên trả của phiếu thu: KH hoặc BH (bảo hiểm). */
  @Column({ type: 'varchar', length: 10, name: 'payer_type', default: 'KH' })
  payerType: string;

  /** Dòng tiền V2 (`cashflow_vouchers_management`) đã gắn: sao kê NH hoặc sổ quỹ. */
  @Index()
  @Column({ type: 'uuid', name: 'cashflow_management_id', nullable: true })
  cashflowManagementId?: string | null;

  /** Cột V1 (giữ cho mirror `kgara_*`): id dòng sao kê `erp_bank_transactions` (BANK). */
  @Column({ type: 'uuid', name: 'erp_bank_transaction_id', nullable: true })
  erpBankTransactionId?: string | null;

  /** Cột V1 (giữ cho mirror `kgara_*`): id dòng sổ quỹ `erp_bank_transactions` (CASH). */
  @Column({ type: 'uuid', name: 'erp_cash_voucher_id', nullable: true })
  erpCashVoucherId?: string | null;

  @Column({ type: 'boolean', name: 'is_auto_expected', default: false })
  isAutoExpected: boolean;

  @Column({ type: 'boolean', name: 'is_auto_commission', default: false })
  isAutoCommission: boolean;

  @Column({ type: 'smallint', name: 'pnl_period_year', nullable: true })
  pnlPeriodYear?: number | null;

  @Column({ type: 'smallint', name: 'pnl_period_month', nullable: true })
  pnlPeriodMonth?: number | null;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'pnl_commission_type',
    nullable: true,
  })
  pnlCommissionType?: string | null;

  @Column({ type: 'uuid', name: 'pnl_commission_anchor_id', nullable: true })
  pnlCommissionAnchorId?: string | null;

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
