/** Dòng tiền vào để lập phiếu thu. $1 id dòng, $2 chi nhánh. */
export const RECEIPT_LINE_SQL = `
SELECT m.id, m.voucher_code AS code, m.source_type AS "sourceType",
       to_char(m.trans_date, 'YYYY-MM-DD') AS date, m.credit_amount::float8 AS amount,
       (coalesce(m.cashflow_purpose, '') = 'INTERNAL_TRANSFER'
         OR coalesce(m.description, '') ILIKE '%chuyen von noi bo%') AS "isInternal"
  FROM cashflow_vouchers_management m
 WHERE m.id = $1::uuid AND m.is_deleted = false AND m.credit_amount > 0
   AND ($2::uuid IS NULL OR m.branch_id = $2::uuid OR $2::uuid = ANY(m.branch_ids)
        OR (m.branch_id IS NULL AND coalesce(cardinality(m.branch_ids), 0) = 0))`;

/**
 * Phiếu garage còn hiệu lực đang gắn dòng tiền $1, trừ phiếu $2. Tính cả liên kết sao kê V1 (cùng id
 * phiếu): dữ liệu cũ chỉ có liên kết ở đó, bỏ qua thì một khoản tiền bị ghi thu hai lần.
 */
export const RECEIPT_LINE_VOUCHERS_SQL = `
SELECT v.voucher_code AS code
  FROM cashflow_vouchers_garage v
  LEFT JOIN kgara_cashflow_vouchers k ON k.id = v.id
 WHERE v.is_deleted = false AND v.status <> 'CANCELLED'
   AND v.id IS DISTINCT FROM $2::uuid
   AND coalesce(v.cashflow_management_id, k.erp_bank_transaction_id) = $1::uuid
 ORDER BY v.voucher_code`;

const RECEIVABLE = `d.case_id = ANY($1::uuid[]) AND d.direction = 'RECEIVABLE'
   AND d.is_deleted = false AND d.excluded = false AND d.status <> 'VOID'`;

/** Khóa các khoản phải thu của phiếu dịch vụ $1 theo id, để số còn nợ không đổi trong lúc lập phiếu. */
export const LOCK_RECEIPT_DEBTS_SQL = `
SELECT d.id FROM debts_garage d
 WHERE ${RECEIVABLE}
 ORDER BY d.id
   FOR UPDATE`;

/** Số còn nợ theo bên của các phiếu dịch vụ $1. */
export const RECEIPT_DEBTS_SQL = `
SELECT d.case_id AS "caseId", c.case_code AS "caseCode",
       CASE WHEN d.party_type = 'INSURER' THEN 'INSURER' ELSE 'CUSTOMER' END AS party,
       sum(d.balance_amount)::float8 AS outstanding
  FROM debts_garage d
  JOIN cases_garage c ON c.id = d.case_id
 WHERE ${RECEIVABLE}
 GROUP BY 1, 2, 3`;
