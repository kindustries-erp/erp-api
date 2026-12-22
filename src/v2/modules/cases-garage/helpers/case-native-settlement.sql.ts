/**
 * Đã thu của phiếu NATIVE (tạo ở v2) đọc từ sổ nợ V2 (`debts_garage`, `debt_allocations_garage`).
 * Phiếu KGara đọc phiếu thu chi V2 (`legacy-case.reader.ts`). Cùng nguồn "đã thanh toán" với trang Công nợ.
 */

/** Khoản phải thu còn hiệu lực của một phiếu. */
const NATIVE_RECEIVABLE_DEBT_WHERE = `d.direction = 'RECEIVABLE' AND d.is_deleted = false AND d.status <> 'VOID'`;

/** Tổng đã thu trên sổ nợ V2 của phiếu `c` (alias cases_garage); NULL khi chưa có khoản nợ. */
export const NATIVE_RECEIPT_SUM_SQL = `(SELECT SUM(d.settled_amount) FROM debts_garage d WHERE d.case_id = "c"."id" AND ${NATIVE_RECEIVABLE_DEBT_WHERE})`;

/** Đã thu một bên trên sổ nợ V2: bảo hiểm là khoản nợ đối tượng INSURER, còn lại là khách. */
export const nativePayerReceiptSumSql = (insurer: boolean) =>
  `(SELECT SUM(d.settled_amount) FROM debts_garage d WHERE d.case_id = "c"."id" AND ${NATIVE_RECEIVABLE_DEBT_WHERE} AND d.party_type ${insurer ? '=' : '<>'} 'INSURER')`;

/** Đã thu theo từng phiếu NATIVE trong danh sách `$1` (uuid[]). */
export const NATIVE_RECEIPT_SUMS_BY_CASE_SQL = `
SELECT d.case_id AS "caseId", SUM(d.settled_amount) AS "receipts",
  SUM(CASE WHEN d.party_type = 'INSURER' THEN d.settled_amount ELSE 0 END) AS "insurerReceipts"
FROM debts_garage d
JOIN cases_garage cg ON cg.id = d.case_id AND cg.origin = 'NATIVE'
WHERE d.case_id = ANY($1) AND ${NATIVE_RECEIVABLE_DEBT_WHERE}
GROUP BY d.case_id`;

/** Id dòng tiền V2 của một phân bổ (dạng text); NULL là thu ngoài hệ thống. */
const NATIVE_TRANSACTION_ID_SQL = `COALESCE(v.cashflow_management_id::text, CASE WHEN a.source_type = 'BANK_TRANSACTION' THEN a.source_id END)`;

/**
 * Phân bổ phải thu còn hiệu lực (không phải dòng đảo, chưa bị đảo) của phiếu NATIVE `$1`, cùng dạng
 * `CaseSettlementDetail`. Bên trả lấy theo đối tượng khoản nợ: bảo hiểm là `BH`, còn lại `KH`.
 * Dòng tiền lấy từ phiếu thu chi đã nối sổ quỹ hoặc sao kê V2, hoặc nguồn phân bổ là giao dịch ngân hàng.
 */
export const NATIVE_SETTLEMENT_DETAIL_SQL = `
SELECT a.id, 'RECEIPT' AS "settlementType",
  CASE WHEN ${NATIVE_TRANSACTION_ID_SQL} IS NOT NULL THEN 'ON_SYSTEM' ELSE 'OFF_SYSTEM_MANUAL' END AS "sourceChannel",
  COALESCE(v.payment_method, 'OTHER') AS "paymentMethod",
  CASE WHEN d.party_type = 'INSURER' THEN 'BH' ELSE 'KH' END AS "payerType",
  NULL AS category, a.amount,
  COALESCE(a.trans_date, v.trans_date)::text AS "transDate",
  COALESCE(v.partner_name, d.party_name) AS "partnerName", NULL AS note,
  COALESCE(v.voucher_code, a.source_id) AS "receiptNumber",
  ${NATIVE_TRANSACTION_ID_SQL} AS "bankTransactionId",
  a.voucher_id AS "cashflowVoucherId",
  t.reference_number AS "referenceNumber", t.source_type AS "transactionSourceType",
  t.correspondent_name AS "correspondentName",
  b.bank_name AS "bankName", b.account_number AS "accountNumber", cb.name AS "cashBookName",
  a.created_at AS "createdAt"
FROM debt_allocations_garage a
JOIN debts_garage d ON d.id = a.debt_id
JOIN cases_garage cg ON cg.id = d.case_id AND cg.origin = 'NATIVE'
LEFT JOIN cashflow_vouchers_garage v ON v.id = a.voucher_id
LEFT JOIN cashflow_vouchers_management t ON t.id::text = ${NATIVE_TRANSACTION_ID_SQL}
LEFT JOIN finance_bank_accounts b ON b.id = t.bank_account_id
LEFT JOIN finance_cash_books cb ON cb.id = t.cash_book_id
WHERE d.case_id = $1 AND ${NATIVE_RECEIVABLE_DEBT_WHERE}
  AND a.reversal_of_id IS NULL AND a.reversed_at IS NULL
ORDER BY a.created_at DESC, a.id`;
