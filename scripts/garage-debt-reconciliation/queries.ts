/** SQL đọc cho `reconcile-garage-debts.ts`. $1 = ngày đầu tháng (YYYY-MM-DD), tháng tính theo ngày hoàn thành giờ VN. */
const CASES = `c AS (
  SELECT * FROM cases_garage
   WHERE NOT is_deleted
     AND completed_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
     AND completed_at < ($1::date + interval '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh')`;

export const CASES_SQL = `WITH ${CASES}
SELECT c.id, c.case_code AS code, c.license_plate AS plate, c.customer_name AS customer, c.payer_name AS insurer,
  to_char(c.completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS completed,
  c.total_amount_with_tax::float8 AS total, k.tien_co_thue::float8 AS "totalV1",
  coalesce(c.customer_receivable_amount, 0)::float8 AS "customerDue",
  coalesce(c.insurer_receivable_amount, 0)::float8 AS "insurerDue",
  coalesce(c.quote_detail->>'hasVatInvoice', 'false') = 'true' AS vat,
  c.exclude_from_debt AS "excluded",
  (SELECT coalesce(sum(v.amount), 0)::float8 FROM kgara_cashflow_vouchers v WHERE v.case_id = c.id
     AND v.voucher_type = 'RECEIPT' AND coalesce(v.payment_status, 'PAID') = 'PAID') AS "paidV1",
  (SELECT coalesce(sum(v.amount), 0)::float8 FROM cashflow_vouchers_garage v WHERE v.case_id = c.id
     AND NOT v.is_deleted AND v.voucher_type = 'RECEIPT' AND v.status = 'PAID') AS "paidV2",
  (SELECT coalesce(sum(d.balance_amount), 0)::float8 FROM debts_garage d WHERE d.case_id = c.id
     AND NOT d.is_deleted AND NOT d.excluded AND d.direction = 'RECEIVABLE') AS "receivableV2",
  (SELECT coalesce(sum(d.balance_amount), 0)::float8 FROM debts_garage d WHERE d.case_id = c.id
     AND NOT d.is_deleted AND NOT d.excluded AND d.direction = 'PAYABLE') AS "payableV2"
FROM c LEFT JOIN kgara_cases k ON k.id = c.id ORDER BY c.case_code`;

/** Hóa đơn bán ra đang gắn ở V1 hoặc V2, và hóa đơn ghi đúng mã phiếu nhưng chưa gắn phiếu nào. */
export const INVOICES_SQL = `WITH ${CASES},
inv AS (
  SELECT id, invoice_no, serial_no, description, invoice_date, total_amount, license_plate, buyer_name, buyer_personal_name,
    settlement_order, tax_invoice_status, is_deleted, direction FROM finance_invoices
  UNION ALL
  SELECT id, invoice_no, serial_no, description, invoice_date, total_amount, license_plate, buyer_name, buyer_personal_name,
    settlement_order, tax_invoice_status, is_deleted, direction FROM erp_invoices e
   WHERE NOT EXISTS (SELECT 1 FROM finance_invoices f WHERE f.id = e.id)),
links AS (
  SELECT l."caseDbId" AS case_id, l."invoiceId" AS invoice_id, true AS v1, false AS v2
    FROM kgara_case_linked_invoice l WHERE l."linkType" = 'OUT'
  UNION ALL
  SELECT l.case_id, l.invoice_id, false, true FROM case_invoice_links_garage l WHERE l.link_type = 'OUT'),
pairs AS (
  SELECT case_id, invoice_id, bool_or(v1) AS v1, bool_or(v2) AS v2 FROM links GROUP BY 1, 2
  UNION ALL
  SELECT c.id, i.id, false, false FROM c JOIN inv i
      ON upper(trim(i.settlement_order)) = upper(c.case_code)
   WHERE i.direction = 'OUT' AND NOT i.is_deleted AND coalesce(i.tax_invoice_status, 1) NOT IN (3, 4, 6)
     AND NOT EXISTS (SELECT 1 FROM links l WHERE l.invoice_id = i.id))
SELECT p.case_id AS "caseId", p.v1, p.v2, p.invoice_id AS id, i.id IS NULL AS missing,
  CASE WHEN i.id IS NULL THEN 'không rõ số' ELSE i.invoice_no END AS no, i.serial_no AS serial, i.description, to_char(i.invoice_date, 'YYYY-MM-DD') AS date,
  i.total_amount::float8 AS amount, i.license_plate AS plate,
  coalesce(i.buyer_name, i.buyer_personal_name) AS buyer,
  concat_ws(' ', i.settlement_order, i.description) AS text,
  i.tax_invoice_status AS "taxStatus", coalesce(i.is_deleted, true) AS "isDeleted",
  (SELECT count(DISTINCT l.case_id)::int FROM links l WHERE l.invoice_id = p.invoice_id) AS "caseCount",
  (SELECT coalesce(sum(a.amount), 0)::float8 FROM finance_netoff_allocations a WHERE a.target_id = p.invoice_id
     AND a.target_type = 'INVOICE' AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL) AS "nettedV2",
  ARRAY(SELECT n.bank_transaction_id::text FROM erp_invoice_voucher_netoff n WHERE n.invoice_id = p.invoice_id
        UNION SELECT a.source_id::text FROM finance_netoff_allocations a WHERE a.target_id = p.invoice_id
     AND a.target_type = 'INVOICE' AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL) AS "nettedLines"
FROM pairs p JOIN c ON c.id = p.case_id LEFT JOIN inv i ON i.id = p.invoice_id
ORDER BY c.case_code, i.invoice_no`;

const LINE = `m.id AS "lineId", m.voucher_code AS "lineCode", m.source_type AS "sourceType",
  to_char(m.trans_date, 'YYYY-MM-DD') AS "lineDate", m.credit_amount::float8 AS "lineAmount",
  m.correspondent_name AS sender, m.description,
  (coalesce(m.cashflow_purpose, '') = 'INTERNAL_TRANSFER'
    OR coalesce(m.description, '') ILIKE '%chuyen von noi bo%') AS "isInternal"`;

/** Phiếu thu, chi đã thanh toán, kèm dòng sao kê đang gắn ở V2 (ưu tiên) hoặc V1. */
export const VOUCHERS_SQL = `WITH ${CASES},
used AS (
  SELECT coalesce(v.cashflow_management_id, k.erp_bank_transaction_id) AS line_id, sum(v.amount) AS amount
    FROM cashflow_vouchers_garage v LEFT JOIN kgara_cashflow_vouchers k ON k.id = v.id
   WHERE NOT v.is_deleted AND v.status = 'PAID' AND v.voucher_type = 'RECEIPT' GROUP BY 1)
SELECT v.id, v.case_id AS "caseId", v.voucher_code AS code, v.voucher_type AS type, v.amount::float8 AS amount,
  to_char(v.trans_date, 'YYYY-MM-DD') AS date, v.payer_type AS "payerType", v.payment_method AS method,
  v.payment_content AS content, v.partner_name AS partner, v.note,
  k.erp_bank_transaction_id AS "bankV1", v.cashflow_management_id AS "bankV2",
  (v.amount - (SELECT coalesce(sum(a.amount), 0) FROM debt_allocations_garage a WHERE a.voucher_id = v.id
     AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL))::float8 AS "looseAmount",
  coalesce(u.amount, 0)::float8 AS "usedAmount", ${LINE}
FROM c JOIN cashflow_vouchers_garage v ON v.case_id = c.id AND NOT v.is_deleted AND v.status = 'PAID'
LEFT JOIN kgara_cashflow_vouchers k ON k.id = v.id
LEFT JOIN cashflow_vouchers_management m
  ON m.id = coalesce(v.cashflow_management_id, k.erp_bank_transaction_id) AND NOT m.is_deleted
LEFT JOIN used u ON u.line_id = m.id
ORDER BY c.case_code, v.voucher_type DESC, v.trans_date, v.voucher_code`;

/** Dòng tiền vào chưa phiếu nào dùng, nội dung có biển số xe của phiếu trong tháng ($1). */
export const FREE_LINES_SQL = `WITH ${CASES}
SELECT c.id AS "caseId", ${LINE}
FROM c JOIN cashflow_vouchers_management m
  ON length(regexp_replace(coalesce(c.license_plate, ''), '[^0-9A-Za-z]', '', 'g')) >= 7
 AND regexp_replace(upper(coalesce(m.description, '')), '[^0-9A-Z]', '', 'g')
     LIKE '%' || regexp_replace(upper(c.license_plate), '[^0-9A-Z]', '', 'g') || '%'
WHERE NOT m.is_deleted AND m.credit_amount > 0
  AND m.trans_date BETWEEN ($1::date - 60) AND ($1::date + 180)
  AND NOT EXISTS (
    SELECT 1 FROM cashflow_vouchers_garage v LEFT JOIN kgara_cashflow_vouchers k ON k.id = v.id
     WHERE NOT v.is_deleted AND v.status <> 'CANCELLED'
       AND coalesce(v.cashflow_management_id, k.erp_bank_transaction_id) = m.id)
ORDER BY c.case_code, m.trans_date`;

/** Từng khoản công nợ V2 của phiếu, kèm phần mỗi phiếu thu chi đã trừ (bỏ dòng đã đảo và bút đảo: cả hai đều mang số dương nên cộng vào là sai). */
export const DEBTS_SQL = `WITH ${CASES}
SELECT d.id, d.case_id AS "caseId", d.direction, d.party_type AS "partyType",
  d.party_code AS "partyCode", nullif(d.party_key, '') AS "partyKey", nullif(trim(d.party_name), '') AS "partyName",
  d.original_amount::float8 AS due, d.settled_amount::float8 AS paid,
  coalesce((SELECT json_agg(json_build_object('code', x.code, 'amount', x.amount) ORDER BY x.code) FROM (
    SELECT coalesce(v.voucher_code, a.source_id) AS code, sum(a.amount)::float8 AS amount
      FROM debt_allocations_garage a LEFT JOIN cashflow_vouchers_garage v ON v.id = a.voucher_id
     WHERE a.debt_id = d.id AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
     GROUP BY 1 HAVING sum(a.amount) <> 0) x), '[]') AS vouchers,
  coalesce((SELECT sum(n.amount) FROM finance_netoff_allocations n
             WHERE n.source_type = 'INVOICE' AND n.target_type = 'GARAGE_DEBT' AND n.target_id = d.id
               AND n.reversed_at IS NULL AND n.reversal_of_id IS NULL), 0)::float8 AS invoiced
FROM c JOIN debts_garage d ON d.case_id = c.id AND NOT d.is_deleted AND NOT d.excluded
ORDER BY c.case_code, d.direction DESC, d.party_type, d.party_name`;

const LIVE = (a: string) =>
  `${a}.reversed_at IS NULL AND ${a}.reversal_of_id IS NULL`;

/** Mã phiếu dịch vụ của một phiếu thu chi: dòng chia, `case_id`, hoặc khoản nợ nó đã trừ. */
const VOUCHER_CASES = `SELECT s.case_id FROM cashflow_voucher_case_splits_garage s
     WHERE s.voucher_id = v.id AND NOT s.is_deleted
    UNION SELECT v.case_id WHERE v.case_id IS NOT NULL
    UNION SELECT d.case_id FROM debt_allocations_garage a JOIN debts_garage d ON d.id = a.debt_id
     WHERE a.voucher_id = v.id AND ${LIVE('a')}`;
const CODES = (from: string) =>
  `ARRAY(SELECT DISTINCT k.case_code FROM cases_garage k WHERE k.id IN (${from}) ORDER BY 1)`;

/**
 * Chứng từ đang được dùng ở đâu, tính trên cả DB chứ không chỉ các phiếu trong tháng: chứng từ của phiếu tháng
 * khác không bị coi là chưa gắn. $1 id chứng từ. `docs`: chứng từ đi kèm.
 */
export const VOUCHER_USE_SQL = `
SELECT v.id, ${CODES(VOUCHER_CASES)} AS cases, '{}'::text[] AS docs,
  coalesce((SELECT sum(a.amount) FROM debt_allocations_garage a WHERE a.voucher_id = v.id AND ${LIVE('a')}), 0)::float8 AS used,
  v.note
FROM cashflow_vouchers_garage v WHERE v.id = ANY($1::uuid[])`;

export const STATEMENT_USE_SQL = `
SELECT m.id, ${CODES(`SELECT x.case_id FROM cashflow_vouchers_garage v CROSS JOIN LATERAL (${VOUCHER_CASES}) x
     WHERE v.cashflow_management_id = m.id AND NOT v.is_deleted AND v.status <> 'CANCELLED'`)} AS cases,
  ARRAY(SELECT DISTINCT i.invoice_no FROM finance_netoff_allocations a JOIN finance_invoices i ON i.id = a.target_id
     WHERE a.source_id = m.id AND a.target_type = 'INVOICE' AND ${LIVE('a')} ORDER BY 1) AS docs,
  greatest(
    coalesce((SELECT sum(v.amount) FROM cashflow_vouchers_garage v WHERE v.cashflow_management_id = m.id
      AND NOT v.is_deleted AND v.status = 'PAID'), 0),
    coalesce((SELECT sum(a.amount) FROM finance_netoff_allocations a WHERE a.source_id = m.id
      AND a.target_type = 'INVOICE' AND ${LIVE('a')}), 0))::float8 AS used
FROM cashflow_vouchers_management m WHERE m.id = ANY($1::uuid[])`;

export const INVOICE_USE_SQL = `
SELECT i.id, ${CODES(`SELECT l.case_id FROM case_invoice_links_garage l WHERE l.invoice_id = i.id
    UNION SELECT d.case_id FROM finance_netoff_allocations a JOIN debts_garage d ON d.id = a.target_id
     WHERE a.source_id = i.id AND a.target_type = 'GARAGE_DEBT' AND ${LIVE('a')}`)} AS cases,
  ARRAY(SELECT DISTINCT m.voucher_code FROM finance_netoff_allocations a JOIN cashflow_vouchers_management m ON m.id = a.source_id
     WHERE a.target_id = i.id AND a.target_type = 'INVOICE' AND ${LIVE('a')} ORDER BY 1) AS docs,
  coalesce((SELECT sum(a.amount) FROM finance_netoff_allocations a WHERE a.source_id = i.id
     AND a.target_type = 'GARAGE_DEBT' AND ${LIVE('a')}), 0)::float8 AS used
FROM finance_invoices i WHERE i.id = ANY($1::uuid[])`;

/** Ngày của phiếu và tuổi nợ lớn nhất của khoản còn mở, cho sheet Thông tin phiếu. $1 id phiếu. */
export const CASE_AGING_SQL = `
SELECT c.id,
  to_char(coalesce(c.issued_at, c.received_at, c.created_at) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS "caseDate",
  (SELECT max((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - d.due_base_date::date)::int FROM debts_garage d
    WHERE d.case_id = c.id AND NOT d.is_deleted AND NOT d.excluded AND d.status <> 'VOID' AND d.balance_amount > 0) AS aging
FROM cases_garage c WHERE c.id = ANY($1::uuid[])`;
