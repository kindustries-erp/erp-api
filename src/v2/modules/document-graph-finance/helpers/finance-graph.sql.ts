/** Câu đọc hóa đơn, dòng tiền, cấn trừ và bút toán cho sơ đồ chứng từ liên kết (chỉ bảng V2). */

/** Tên cột giữ dạng snake_case để dùng chung `buildInvoiceTraceNodeFields`. */
export const GRAPH_INVOICES_SQL = `SELECT i.id, i.invoice_no, i.serial_no, i.direction,
    to_char(i.invoice_date, 'YYYY-MM-DD') AS invoice_date, i.total_amount, i.pre_vat_amount, i.vat_rate,
    i.vat_amount, i.discount_amount, i.description, i.status, i.seller_name, i.seller_tax_code, i.buyer_name,
    i.buyer_personal_name, i.tax_invoice_status, i.related_invoice_no, i.related_serial_no
  FROM finance_invoices i
  WHERE i.id = ANY($1::uuid[]) AND i.is_deleted = false
  ORDER BY i.invoice_date, i.id`;

export interface GraphInvoiceRow extends Record<string, unknown> {
  id: string;
  invoice_no: string;
  serial_no: string | null;
  direction: string;
  invoice_date: string | null;
  total_amount: string | null;
  status: string | null;
  seller_tax_code: string | null;
  tax_invoice_status: number | null;
  related_invoice_no: string | null;
  related_serial_no: string | null;
}

export const GRAPH_TRANSACTIONS_SQL = `SELECT t.id, t.source_type AS "sourceType", t.voucher_type AS "voucherType",
    t.voucher_code AS "voucherCode", t.reference_number AS "referenceNumber", t.amount,
    to_char(t.trans_date, 'YYYY-MM-DD') AS "transDate",
    COALESCE(NULLIF(btrim(t.correspondent_name), ''), t.partner_name) AS "partnerName",
    b.bank_name AS "bankName", b.account_number AS "accountNumber", cb.name AS "cashBookName"
  FROM cashflow_vouchers_management t
  LEFT JOIN finance_bank_accounts b ON b.id = t.bank_account_id
  LEFT JOIN finance_cash_books cb ON cb.id = t.cash_book_id
  WHERE t.id = ANY($1::uuid[]) AND t.is_deleted = false
  ORDER BY t.trans_date, t.id`;

export interface GraphTransactionRow {
  id: string;
  sourceType: 'BANK' | 'CASH';
  voucherType: 'RECEIPT' | 'PAYMENT';
  voucherCode: string | null;
  referenceNumber: string | null;
  amount: string;
  transDate: string | null;
  partnerName: string | null;
  bankName: string | null;
  accountNumber: string | null;
  cashBookName: string | null;
}

/** Cặp dòng tiền và hóa đơn: `amount` có giá trị là cấn trừ còn hiệu lực, null là chỉ liên kết tra cứu. */
export interface GraphPairRow {
  invoiceId: string;
  transactionId: string;
  amount: string | null;
}

/** Cặp vừa cấn trừ vừa liên kết chỉ trả dòng cấn trừ. */
const pairsSql = (side: 'invoice_id' | 'transaction_id', param: string) =>
  `SELECT p.invoice_id AS "invoiceId", p.transaction_id AS "transactionId", SUM(p.amount) AS amount
  FROM (
    SELECT a.target_id AS invoice_id, a.source_id AS transaction_id, a.amount
    FROM finance_netoff_allocations a
    WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
      AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
    UNION ALL
    SELECT l.invoice_id, l.cashflow_voucher_id, NULL::numeric
    FROM cashflow_invoice_links l WHERE l.is_deleted = false
  ) p
  WHERE p.${side} = ${param}
  GROUP BY p.invoice_id, p.transaction_id
  ORDER BY p.invoice_id, p.transaction_id`;

export const GRAPH_INVOICE_TRANSACTIONS_SQL = pairsSql(
  'invoice_id',
  'ANY($1::uuid[])',
);
export const GRAPH_TRANSACTION_INVOICES_SQL = pairsSql(
  'transaction_id',
  'ANY($1::uuid[])',
);

/** Bút toán chờ duyệt hoặc đã ghi sổ của chứng từ $2 thuộc nguồn $1. */
export const GRAPH_JOURNALS_SQL = `SELECT j.id, j.entry_no AS "entryNo", j.status, j.total_amount AS "totalAmount",
    to_char(COALESCE(j.entry_date, j.document_date), 'YYYY-MM-DD') AS "entryDate"
  FROM journal_entries_finance j
  WHERE j.source_type = ANY($1::text[]) AND j.source_id = $2
    AND j.is_deleted = false AND j.status IN ('PENDING', 'POSTED')
  ORDER BY j.created_at, j.id`;

export interface GraphJournalRow {
  id: string;
  entryNo: string | null;
  status: string;
  totalAmount: string | null;
  entryDate: string | null;
}
