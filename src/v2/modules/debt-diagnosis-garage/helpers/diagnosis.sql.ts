const DAY = (column: string) =>
  `to_char(${column} AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`;

/** Phiếu dịch vụ có khoản phải thu còn hiệu lực. */
const DEBT_CASES = `
  FROM cases_garage c
  JOIN LATERAL (
    SELECT sum(d.balance_amount)::float8 AS outstanding
      FROM debts_garage d
     WHERE d.case_id = c.id AND d.direction = 'RECEIVABLE'
       AND d.is_deleted = false AND d.excluded = false AND d.status <> 'VOID'
    HAVING count(*) > 0
  ) o ON true
 WHERE c.is_deleted = false AND c.external_deleted_at IS NULL
   AND c.status <> 'CANCELLED' AND c.exclude_from_debt = false
   AND ($1::uuid IS NULL OR c.branch_id = $1::uuid)`;

/** Danh mục để nhận ra xe, mã phiếu, tên khách trong câu hỏi. $1 chi nhánh. */
export const DIAGNOSIS_SUBJECTS_SQL = `
SELECT c.id, c.case_code AS code, c.license_plate AS plate,
       c.customer_name AS customer, o.outstanding,
       ${DAY('coalesce(c.completed_at, c.issued_at, c.created_at)')} AS day
${DEBT_CASES}
 ORDER BY (o.outstanding > 0) DESC, day DESC`;

/** Phiếu dịch vụ cần chẩn đoán. $1 chi nhánh, $2 id phiếu. */
export const DIAGNOSIS_CASES_SQL = `
SELECT c.id, c.case_code AS code, c.license_plate AS plate,
       c.customer_name AS "customerName", c.payer_name AS "insurerName",
       ${DAY('coalesce(c.issued_at, c.received_at, c.created_at)')} AS "issuedDate",
       ${DAY('c.completed_at')} AS "completedDate",
       coalesce(c.total_amount_with_tax, 0)::float8 AS total,
       coalesce((coalesce(c.quote_detail, c.source_snapshot->'quoteDetail')->>'hasVatInvoice')::boolean, false) AS "hasVatInvoice"
${DEBT_CASES}
   AND c.id = ANY($2::uuid[])`;

/** Phải thu theo bên. $1 id phiếu. */
export const DIAGNOSIS_DEBTS_SQL = `
SELECT d.case_id, CASE WHEN d.party_type = 'INSURER' THEN 'INSURER' ELSE 'CUSTOMER' END AS party,
       sum(d.original_amount)::float8 AS expected, sum(d.settled_amount)::float8 AS paid,
       sum(d.balance_amount)::float8 AS outstanding
  FROM debts_garage d
 WHERE d.case_id = ANY($1::uuid[]) AND d.direction = 'RECEIVABLE'
   AND d.is_deleted = false AND d.excluded = false AND d.status <> 'VOID'
 GROUP BY 1, 2
 ORDER BY 1, 2`;

/**
 * Hóa đơn bán ra của phiếu $1, gộp nguồn V1 (`erp_invoices`) và V2 (`finance_invoices`), nối bằng lệnh
 * quyết toán hoặc bảng liên kết. Bỏ hóa đơn đã hủy (6) và đã bị thay thế (4) theo trạng thái cơ quan thuế.
 */
export const DIAGNOSIS_INVOICES_SQL = `
WITH src AS (
  SELECT 1 AS rank, i.id, i.serial_no, i.invoice_no, i.invoice_date, i.buyer_name, i.buyer_personal_name,
         i.total_amount, i.settlement_order, i.direction, i.status, i.tax_invoice_status, i.is_deleted
    FROM finance_invoices i
  UNION ALL
  SELECT 2, i.id, i.serial_no, i.invoice_no, i.invoice_date, i.buyer_name, i.buyer_personal_name,
         i.total_amount, i.settlement_order, i.direction, i.status, i.tax_invoice_status, i.is_deleted
    FROM erp_invoices i
), links AS (
  SELECT l.case_id, l.invoice_id FROM case_invoice_links_garage l WHERE l.case_id = ANY($1::uuid[])
  UNION
  SELECT k."caseDbId", k."invoiceId" FROM kgara_case_linked_invoice k WHERE k."caseDbId" = ANY($1::uuid[])
), hits AS (
  SELECT l.case_id, s.* FROM links l JOIN src s ON s.id = l.invoice_id
  UNION
  SELECT c.id, s.* FROM cases_garage c JOIN src s ON s.settlement_order = c.case_code
   WHERE c.id = ANY($1::uuid[])
)
SELECT DISTINCT ON (h.case_id, coalesce(h.serial_no, ''), h.invoice_no)
       h.case_id, h.id, CASE WHEN h.rank = 1 THEN 'V2' ELSE 'V1' END AS source,
       h.serial_no AS "serialNo", h.invoice_no AS "invoiceNo",
       to_char(h.invoice_date, 'YYYY-MM-DD') AS "invoiceDate",
       coalesce(nullif(trim(h.buyer_name), ''), nullif(trim(h.buyer_personal_name), '')) AS "buyerName",
       coalesce(h.total_amount, 0)::float8 AS total
  FROM hits h
 WHERE h.is_deleted = false AND h.direction = 'OUT' AND h.status <> 'CANCELLED'
   AND coalesce(h.tax_invoice_status, 1) NOT IN (4, 6)
 ORDER BY h.case_id, coalesce(h.serial_no, ''), h.invoice_no, h.rank`;

/** Phần của từng phiếu thu theo phiếu dịch vụ: có dòng chia thì lấy dòng chia, không thì lấy cả phiếu. */
const RECEIPT_SHARES = `
  SELECT s.case_id, s.voucher_id, s.amount
    FROM cashflow_voucher_case_splits_garage s
   WHERE s.is_deleted = false AND s.amount > 0
  UNION ALL
  SELECT v.case_id, v.id, v.amount
    FROM cashflow_vouchers_garage v
   WHERE v.is_deleted = false AND v.case_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM cashflow_voucher_case_splits_garage s2
                      WHERE s2.voucher_id = v.id AND s2.is_deleted = false)`;

/** Phiếu thu đã thu của phiếu $1. Dòng tiền gắn ở V2, chưa có thì lấy liên kết sao kê V1 (cùng id). */
export const DIAGNOSIS_RECEIPTS_SQL = `
WITH shares AS (${RECEIPT_SHARES})
SELECT sh.case_id, v.id, v.voucher_code AS code,
       CASE WHEN v.payer_type = 'BH' THEN 'INSURER' ELSE 'CUSTOMER' END AS party,
       to_char(v.trans_date, 'YYYY-MM-DD') AS date, sh.amount::float8 AS amount,
       v.payment_method AS method,
       (v.amount - (SELECT sum(x.amount) FROM shares x WHERE x.voucher_id = v.id))::float8 AS unallocated,
       coalesce(v.cashflow_management_id, k.erp_bank_transaction_id) AS "linkedLineId"
  FROM shares sh
  JOIN cashflow_vouchers_garage v ON v.id = sh.voucher_id AND v.is_deleted = false
       AND v.voucher_type = 'RECEIPT' AND v.status = 'PAID'
  LEFT JOIN kgara_cashflow_vouchers k ON k.id = v.id
 WHERE sh.case_id = ANY($1::uuid[])
 ORDER BY v.trans_date, v.voucher_code`;

/** Dòng tiền vào từ ngày $2 (và các dòng $3 đã gắn, đã xác nhận). $1 chi nhánh. */
export const DIAGNOSIS_BANK_LINES_SQL = `
SELECT m.id, m.voucher_code AS code, m.source_type AS "sourceType",
       m.bank_account_id AS "bankAccountId",
       to_char(m.trans_date, 'YYYY-MM-DD') AS date, m.credit_amount::float8 AS amount,
       m.correspondent_name AS "senderName", m.description,
       (coalesce(m.cashflow_purpose, '') = 'INTERNAL_TRANSFER'
         OR coalesce(m.description, '') ILIKE '%chuyen von noi bo%') AS "isInternal"
  FROM cashflow_vouchers_management m
 WHERE m.is_deleted = false AND m.credit_amount > 0
   AND (m.id = ANY($3::uuid[])
     OR (m.trans_date >= $2::date
       AND ($1::uuid IS NULL OR m.branch_id = $1::uuid OR $1::uuid = ANY(m.branch_ids)
            OR (m.branch_id IS NULL AND coalesce(cardinality(m.branch_ids), 0) = 0))))
 ORDER BY m.trans_date, m.id`;

/** Phiếu thu đã dùng các dòng tiền $1, theo phiếu dịch vụ. */
export const DIAGNOSIS_LINE_USAGE_SQL = `
WITH shares AS (${RECEIPT_SHARES})
SELECT coalesce(v.cashflow_management_id, k.erp_bank_transaction_id) AS line_id,
       sh.case_id, c.case_code, sum(sh.amount)::float8 AS amount
  FROM cashflow_vouchers_garage v
  LEFT JOIN kgara_cashflow_vouchers k ON k.id = v.id
  JOIN shares sh ON sh.voucher_id = v.id
  LEFT JOIN cases_garage c ON c.id = sh.case_id
 WHERE v.is_deleted = false AND v.voucher_type = 'RECEIPT' AND v.status = 'PAID'
   AND coalesce(v.cashflow_management_id, k.erp_bank_transaction_id) = ANY($1::uuid[])
 GROUP BY 1, 2, 3`;

/**
 * Phiếu garage còn hiệu lực đang gắn các dòng tiền $1, kể cả của chính phiếu đang xem và phiếu chưa chia
 * cho phiếu dịch vụ nào. Cùng điều kiện với `RECEIPT_LINE_VOUCHERS_SQL`: có phiếu thì không lập thêm.
 */
export const DIAGNOSIS_LINE_VOUCHERS_SQL = `
SELECT coalesce(v.cashflow_management_id, k.erp_bank_transaction_id) AS line_id,
       v.voucher_code AS code
  FROM cashflow_vouchers_garage v
  LEFT JOIN kgara_cashflow_vouchers k ON k.id = v.id
 WHERE v.is_deleted = false AND v.status <> 'CANCELLED'
   AND coalesce(v.cashflow_management_id, k.erp_bank_transaction_id) = ANY($1::uuid[])
 ORDER BY v.voucher_code`;

/** Xác nhận còn hiệu lực của phiếu $1. */
export const DIAGNOSIS_CONFIRMATIONS_SQL = `
SELECT f.id, f.case_id, f.management_id, f.party_type AS party,
       f.confirmed_by_name AS "byName", f.created_at AS at
  FROM debt_diagnosis_confirmations_garage f
 WHERE f.is_deleted = false AND f.case_id = ANY($1::uuid[])`;

/** Ngày mới nhất của sao kê và sổ quỹ đã nhập, để người xem biết dữ liệu tới đâu. $1 chi nhánh. */
export const DIAGNOSIS_COVERAGE_SQL = `
SELECT to_char(max(m.trans_date) FILTER (WHERE m.source_type = 'BANK'), 'YYYY-MM-DD') AS "bankTo",
       to_char(max(m.trans_date) FILTER (WHERE m.source_type = 'CASH'), 'YYYY-MM-DD') AS "cashTo"
  FROM cashflow_vouchers_management m
 WHERE m.is_deleted = false
   AND ($1::uuid IS NULL OR m.branch_id = $1::uuid OR $1::uuid = ANY(m.branch_ids))`;
