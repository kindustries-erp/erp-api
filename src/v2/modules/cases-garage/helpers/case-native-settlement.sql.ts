/**
 * Đã thu của phiếu NATIVE (tạo ở v2) đọc từ sổ nợ V2 (`debts_garage`, `debt_allocations_garage`).
 * Phiếu NATIVE không có `kgara_cases` nên phiếu thu không được chép sang `kgara_case_settlements`
 * (xem `LegacyKgaraMirrorService`); phiếu KGara vẫn đọc bảng V1. Cùng nguồn "đã thanh toán" với trang Công nợ.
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

/**
 * Phân bổ phải thu còn hiệu lực (không phải dòng đảo, chưa bị đảo) của phiếu NATIVE `$1`, cùng dạng
 * `CaseSettlementDetail`. Bên trả lấy theo đối tượng khoản nợ: bảo hiểm là `BH`, còn lại `KH`.
 * Giao dịch ngân hàng lấy từ nguồn phân bổ V2 (`source_id`), không đọc cột V1 của phiếu thu chi.
 */
export const NATIVE_SETTLEMENT_DETAIL_SQL = `
SELECT a.id, 'RECEIPT' AS "settlementType",
  CASE WHEN a.source_type = 'BANK_TRANSACTION' THEN 'ON_SYSTEM' ELSE 'OFF_SYSTEM_MANUAL' END AS "sourceChannel",
  COALESCE(v.payment_method, 'OTHER') AS "paymentMethod",
  CASE WHEN d.party_type = 'INSURER' THEN 'BH' ELSE 'KH' END AS "payerType",
  NULL AS category, a.amount,
  COALESCE(a.trans_date, v.trans_date)::text AS "transDate",
  COALESCE(v.partner_name, d.party_name) AS "partnerName", NULL AS note,
  COALESCE(v.voucher_code, a.source_id) AS "receiptNumber",
  CASE WHEN a.source_type = 'BANK_TRANSACTION' THEN a.source_id END AS "bankTransactionId",
  a.voucher_id AS "cashflowVoucherId",
  NULL AS "referenceNumber", NULL AS "transactionSourceType", NULL AS "correspondentName",
  NULL AS "bankName", NULL AS "accountNumber", NULL AS "cashBookName",
  a.created_at AS "createdAt"
FROM debt_allocations_garage a
JOIN debts_garage d ON d.id = a.debt_id
JOIN cases_garage cg ON cg.id = d.case_id AND cg.origin = 'NATIVE'
LEFT JOIN cashflow_vouchers_garage v ON v.id = a.voucher_id
WHERE d.case_id = $1 AND ${NATIVE_RECEIVABLE_DEBT_WHERE}
  AND a.reversal_of_id IS NULL AND a.reversed_at IS NULL
ORDER BY a.created_at DESC, a.id`;
