import type {
  TableColumnMap,
  TableColumnType,
  TableSummaryColumn,
} from '@/common/utils/table-query';

import {
  ROW_INVOICE_NOS_SQL,
  ROW_LINK_STATUS_SQL,
  ROW_NETOFF_STATUS_SQL,
  ROW_UNNETTED_SQL,
} from './cashflow-management-links.sql';

const col = (sql: string, type: TableColumnType) => ({ sql, type });

/** Thời điểm giao dịch theo giờ VN (cột lưu timestamptz). */
export const TRANSACTED_AT_VN = `(v.transacted_at AT TIME ZONE 'Asia/Ho_Chi_Minh')`;

/** Số tiền có dấu: thu (credit) dương, chi (debit) âm. */
export const SIGNED_AMOUNT_SQL = '(v.credit_amount - v.debit_amount)';

/** Tên đối tác đúng như màn hình hiện: danh mục theo `partner_id`, rồi tên chép từ sao kê, rồi tên đối ứng. */
export const PARTNER_DISPLAY_SQL = `COALESCE(
  (SELECT NULLIF(bp.name, '') FROM business_partners_management bp WHERE bp.id = v.partner_id),
  NULLIF(v.partner_name, ''), v.correspondent_name)`;

/**
 * Whitelist cột lọc/sắp xếp (bí danh `v`). SQL cố định, không lấy từ input.
 * `transDate` là cột `date` đã theo giờ VN; `transactedAt` đổi sang giờ VN khi lọc.
 * Giá trị `__BLANK__` của lọc cột do `applyTableFilters` xử lý chung.
 */
export const CASHFLOW_MANAGEMENT_COLUMNS: TableColumnMap = {
  voucherCode: col('v.voucher_code', 'text'),
  voucherType: col('v.voucher_type', 'text'),
  status: col('v.status', 'status'),
  sourceType: col('v.source_type', 'status'),
  transDate: col('v.trans_date', 'date'),
  /** Cột Kỳ của bảng V2 (lọc trọn tháng), cùng ngày với `transDate`. */
  periodDate: col('v.trans_date', 'date'),
  transactedAt: col(TRANSACTED_AT_VN, 'date'),
  amount: col('v.amount', 'number'),
  signedAmount: col(SIGNED_AMOUNT_SQL, 'number'),
  creditAmount: col('v.credit_amount', 'number'),
  debitAmount: col('v.debit_amount', 'number'),
  balance: col('v.balance', 'number'),
  description: col('v.description', 'text'),
  referenceNumber: col('v.reference_number', 'text'),
  seqNo: col('v.seq_no', 'text'),
  correspondentName: col('v.correspondent_name', 'text'),
  correspondentAccount: col('v.correspondent_account', 'text'),
  correspondentBank: col('v.correspondent_bank', 'text'),
  partnerName: col(PARTNER_DISPLAY_SQL, 'text'),
  cashflowClassification: col('v.cashflow_classification', 'status'),
  cashflowPurpose: col('v.cashflow_purpose', 'status'),
  invoiceStatus: col('v.invoice_status', 'status'),
  paymentMethod: col('v.payment_method', 'text'),
  note: col('v.note', 'text'),
  source: col('v.source', 'status'),
  importBatchId: col('v.import_batch_id', 'text'),
  bankCode: col(
    '(SELECT ba.bank_code FROM finance_bank_accounts ba WHERE ba.id = v.bank_account_id)',
    'status',
  ),
  accountNumber: col(
    '(SELECT ba.account_number FROM finance_bank_accounts ba WHERE ba.id = v.bank_account_id)',
    'text',
  ),
  accountName: col(
    `(CASE WHEN v.source_type = 'CASH' THEN (SELECT cb.name FROM finance_cash_books cb WHERE cb.id = v.cash_book_id) ELSE (SELECT trim(concat_ws(' ', ba.bank_name, ba.account_number)) FROM finance_bank_accounts ba WHERE ba.id = v.bank_account_id) END)`,
    'status',
  ),
  linkStatus: col(ROW_LINK_STATUS_SQL, 'status'),
  invoiceNo: col(ROW_INVOICE_NOS_SQL, 'text'),
  netoffStatus: col(ROW_NETOFF_STATUS_SQL, 'status'),
  unnettedAmount: col(ROW_UNNETTED_SQL, 'number'),
};

/** Tổng của list; không tính dòng đã hủy. */
export const CASHFLOW_MANAGEMENT_SUMMARIES: TableSummaryColumn[] = [
  {
    key: 'creditAmount',
    sql: "CASE WHEN v.status <> 'CANCELLED' THEN v.credit_amount ELSE 0 END",
  },
  {
    key: 'debitAmount',
    sql: "CASE WHEN v.status <> 'CANCELLED' THEN v.debit_amount ELSE 0 END",
  },
  {
    key: 'amount',
    sql: "CASE WHEN v.status <> 'CANCELLED' THEN v.amount ELSE 0 END",
  },
  {
    key: 'signedAmount',
    sql: `CASE WHEN v.status <> 'CANCELLED' THEN ${SIGNED_AMOUNT_SQL} ELSE 0 END`,
  },
];

/** Cột tìm kiếm nhanh (đa từ khóa, không dấu do util chung xử lý). */
export const CASHFLOW_MANAGEMENT_SEARCH = [
  'v.voucher_code',
  'v.description',
  'v.reference_number',
  'v.correspondent_name',
  'v.correspondent_account',
  'v.partner_name',
  'v.note',
];
