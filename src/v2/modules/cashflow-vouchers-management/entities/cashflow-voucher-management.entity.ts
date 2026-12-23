import { Column, Entity, Index } from 'typeorm';

import type { CashflowInvoiceStatus } from '../constants/cashflow-invoice-status.constants';

import { BaseCashflowVoucherEntity } from '@/v2/core/data/cashflow-vouchers/entities/base-cashflow-voucher.entity';

/** Nguồn dòng tiền: sao kê ngân hàng hoặc sổ quỹ tiền mặt. */
export type CashflowManagementSourceType = 'BANK' | 'CASH';

/**
 * Dòng tiền quản trị (v2): sao kê ngân hàng + sổ quỹ. Bảng của V2, không còn mirror sang V1.
 * `amount` = số tiền dương; chiều tiền theo `voucherType` (RECEIPT = credit, PAYMENT = debit).
 */
@Entity('cashflow_vouchers_management')
@Index('IDX_cashflow_vouchers_management_source_date', [
  'sourceType',
  'transDate',
])
export class CashflowVoucherManagement extends BaseCashflowVoucherEntity {
  @Column({ type: 'varchar', length: 10, name: 'source_type' })
  sourceType: CashflowManagementSourceType;

  @Index()
  @Column({ type: 'uuid', name: 'bank_account_id', nullable: true })
  bankAccountId?: string | null;

  @Index()
  @Column({ type: 'uuid', name: 'cash_book_id', nullable: true })
  cashBookId?: string | null;

  @Column({ type: 'integer', nullable: true })
  stt?: number | null;

  @Column({ type: 'varchar', length: 255, name: 'seq_no', nullable: true })
  seqNo?: string | null;

  /** Thời điểm giao dịch đầy đủ (giờ phút); `transDate` là ngày theo giờ VN. */
  @Column({ type: 'timestamptz', name: 'transacted_at' })
  transactedAt: Date;

  @Column({ type: 'timestamptz', name: 'efd_date', nullable: true })
  efdDate?: Date | null;

  /** Khóa chống trùng sao kê (null với phiếu tạo tay). Unique từng phần theo tài khoản, xem migration 20261215100000. */
  @Column({
    type: 'varchar',
    length: 512,
    name: 'dedupe_key',
    nullable: true,
  })
  dedupeKey?: string | null;

  @Index()
  @Column({
    type: 'varchar',
    length: 255,
    name: 'reference_number',
    nullable: true,
  })
  referenceNumber?: string | null;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 4,
    name: 'debit_amount',
    default: 0,
  })
  debitAmount: string;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 4,
    name: 'credit_amount',
    default: 0,
  })
  creditAmount: string;

  @Column({ type: 'numeric', precision: 18, scale: 4, nullable: true })
  balance?: string | null;

  /** Diễn giải gốc từ sao kê; khóa, không sửa sau khi nhập. */
  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'correspondent_name',
    nullable: true,
  })
  correspondentName?: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'correspondent_account',
    nullable: true,
  })
  correspondentAccount?: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'correspondent_bank',
    nullable: true,
  })
  correspondentBank?: string | null;

  @Column({
    type: 'uuid',
    name: 'correspondent_accounting_account_id',
    nullable: true,
  })
  correspondentAccountingAccountId?: string | null;

  @Column({ type: 'uuid', name: 'category_id', nullable: true })
  categoryId?: string | null;

  /**
   * Phần tiền chưa cấn vào hóa đơn có hóa đơn hay không (`true`/`false`); null là chưa chọn.
   * Phần đã cấn vào hóa đơn luôn tính là có hóa đơn.
   */
  @Column({ type: 'boolean', name: 'has_invoice', nullable: true })
  hasInvoice?: boolean | null;

  /** Có HĐ / Không HĐ / Chưa có HĐ; null là chưa khai. `has_invoice` giữ đồng bộ theo cột này. */
  @Column({
    type: 'varchar',
    length: 10,
    name: 'invoice_status',
    nullable: true,
  })
  invoiceStatus?: CashflowInvoiceStatus | null;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'cashflow_classification',
    nullable: true,
  })
  cashflowClassification?: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'cashflow_purpose',
    nullable: true,
  })
  cashflowPurpose?: string | null;

  @Index()
  @Column({
    type: 'varchar',
    length: 50,
    name: 'import_batch_id',
    nullable: true,
  })
  importBatchId?: string | null;
}
