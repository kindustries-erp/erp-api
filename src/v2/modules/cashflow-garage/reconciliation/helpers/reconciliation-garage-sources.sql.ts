import {
  INVOICE_DEBT_AGG_SQL,
  invoiceAmountSql,
} from '@/v2/core/data/invoices/helpers/invoice-effective-amount.sql';

const LIVE = (alias: string) =>
  `${alias}.reversed_at IS NULL AND ${alias}.reversal_of_id IS NULL`;

const AMOUNT = invoiceAmountSql({
  total: 'i.total_amount',
  status: 'i.tax_invoice_status',
  debt: 'debt',
});

/** Phiếu thu chi của các phiếu dịch vụ $1, qua dòng chia hoặc `case_id`. */
const CASE_VOUCHERS = `
  SELECT v.id FROM cashflow_vouchers_garage v WHERE v.case_id = ANY($1::uuid[])
  UNION
  SELECT s.voucher_id FROM cashflow_voucher_case_splits_garage s
   WHERE s.is_deleted = false AND s.case_id = ANY($1::uuid[])
  UNION
  SELECT da.voucher_id FROM debt_allocations_garage da
    JOIN debts_garage d ON d.id = da.debt_id
   WHERE d.case_id = ANY($1::uuid[]) AND ${LIVE('da')}`;

/** Khoản công nợ còn hiệu lực. $1 id phiếu dịch vụ. */
export const WORK_DEBTS_SQL = `
SELECT d.id, d.case_id AS "caseId", d.party_type AS "partyType", coalesce(d.party_key, '') AS "partyKey",
       coalesce(d.party_code, '') AS "partyCode", coalesce(nullif(trim(d.party_name), ''), '') AS "partyName",
       d.original_amount::float8 AS amount, d.balance_amount::float8 AS outstanding
  FROM debts_garage d
 WHERE d.case_id = ANY($1::uuid[])
   AND d.is_deleted = false AND d.status <> 'VOID' AND d.excluded = false
 ORDER BY CASE d.party_type WHEN 'CUSTOMER' THEN 1 WHEN 'INSURER' THEN 2 WHEN 'SUPPLIER' THEN 3 ELSE 4 END,
          (d.party_key = '') DESC, d.party_name, d.id`;

/**
 * Toàn bộ thu chi garage trong kỳ $2..$3, cộng phiếu của các phiếu dịch vụ $1. $4 giới hạn.
 * Bỏ phiếu đã hủy.
 */
export const WORK_VOUCHERS_SQL = `
SELECT v.id, v.voucher_code AS code, to_char(v.trans_date, 'YYYY-MM-DD') AS date, v.voucher_type AS type,
       v.status, v.payer_type AS "payerType", coalesce(v.partner_name, '') AS party,
       coalesce(v.payment_content, '') AS content, coalesce(v.payment_method, '') AS method,
       v.amount::float8 AS amount, m.voucher_code AS "statementCode",
       coalesce((SELECT array_agg(DISTINCT s.case_id::text) FROM cashflow_voucher_case_splits_garage s
                  WHERE s.voucher_id = v.id AND s.is_deleted = false),
                CASE WHEN v.case_id IS NULL THEN '{}' ELSE ARRAY[v.case_id::text] END) AS "caseIds"
  FROM cashflow_vouchers_garage v
  LEFT JOIN cashflow_vouchers_management m ON m.id = v.cashflow_management_id AND m.is_deleted = false
 WHERE v.is_deleted = false AND v.status <> 'CANCELLED'
   AND (v.trans_date BETWEEN $2::date AND $3::date OR v.id IN (${CASE_VOUCHERS}))
 ORDER BY v.trans_date, v.voucher_code
 LIMIT $4`;

/** Tiền từng phiếu trả cho từng khoản. $1 id phiếu dịch vụ. */
export const WORK_CASH_SHARES_SQL = `
SELECT da.debt_id AS "debtId", da.voucher_id AS "voucherId", sum(da.amount)::float8 AS amount
  FROM debt_allocations_garage da
  JOIN debts_garage d ON d.id = da.debt_id
  JOIN cashflow_vouchers_garage v ON v.id = da.voucher_id AND v.is_deleted = false AND v.status <> 'CANCELLED'
 WHERE d.case_id = ANY($1::uuid[]) AND ${LIVE('da')}
 GROUP BY 1, 2`;

/** Hóa đơn cấn vào từng khoản. $1 id phiếu dịch vụ. */
export const WORK_INVOICE_SHARES_SQL = `
SELECT a.target_id AS "debtId", a.source_id AS "invoiceId", sum(a.amount)::float8 AS amount
  FROM finance_netoff_allocations a
  JOIN debts_garage d ON d.id = a.target_id
 WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT' AND ${LIVE('a')}
   AND d.case_id = ANY($1::uuid[])
 GROUP BY 1, 2`;

/** Hóa đơn gắn vào phiếu dịch vụ. $1 id phiếu dịch vụ. */
export const WORK_INVOICE_LINKS_SQL = `
SELECT l.case_id AS "caseId", l.invoice_id AS "invoiceId"
  FROM case_invoice_links_garage l
  JOIN finance_invoices i ON i.id = l.invoice_id AND i.is_deleted = false
 WHERE l.case_id = ANY($1::uuid[])
 ORDER BY i.invoice_date, i.invoice_no, i.id`;

/**
 * Toàn bộ hóa đơn trong kỳ $2..$3 kể cả chưa gắn, cộng hóa đơn $1 đã gắn. $4 chiều, $5 giới hạn.
 * Tiền trước thuế lấy tổng trừ thuế để cộng lại luôn ra đúng tổng.
 */
export const WORK_INVOICES_SQL = `
SELECT i.id, i.direction, to_char(i.invoice_date, 'YYYY-MM-DD') AS date,
       coalesce(i.serial_no, '') AS "serialNo", coalesce(i.invoice_no, '') AS "invoiceNo",
       coalesce(CASE i.direction WHEN 'OUT' THEN coalesce(nullif(i.buyer_name, ''), i.buyer_personal_name)
                     ELSE i.seller_name END, '') AS party,
       coalesce(CASE i.direction WHEN 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END, '') AS "taxCode",
       coalesce(i.seller_tax_code, '') AS "sellerTaxCode",
       coalesce(i.vat_rate, 0)::float8 AS "vatRate", coalesce(i.vat_amount, 0)::float8 AS vat,
       coalesce(i.total_amount, 0)::float8 AS total, i.tax_invoice_status AS "taxStatus",
       ${AMOUNT.adjustment}::float8 AS adjustment, (${AMOUNT.linked}) AS "isLinkedAdjustment"
  FROM finance_invoices i
  LEFT JOIN ${INVOICE_DEBT_AGG_SQL} debt ON debt.invoice_id = i.id
 WHERE i.is_deleted = false AND i.direction = $4::text
   AND (i.invoice_date BETWEEN $2::date AND $3::date OR i.id = ANY($1::uuid[]))
 ORDER BY i.invoice_date, i.serial_no, i.invoice_no, i.id
 LIMIT $5`;

/** Toàn bộ dòng tiền trong kỳ $2..$3, cộng dòng $1 (mã) đã gắn với phiếu. $4 nguồn được xem, $5 giới hạn. */
export const WORK_STATEMENTS_SQL = `
SELECT m.id, m.voucher_code AS code, to_char(m.trans_date, 'YYYY-MM-DD') AS date, m.source_type AS source,
       coalesce(nullif(m.correspondent_name, ''), m.partner_name, '') AS party,
       coalesce(m.description, '') AS content,
       CASE m.voucher_type WHEN 'RECEIPT' THEN coalesce(m.amount, 0) ELSE 0 END::float8 AS inflow,
       CASE m.voucher_type WHEN 'RECEIPT' THEN 0 ELSE coalesce(m.amount, 0) END::float8 AS outflow,
       (coalesce(m.cashflow_purpose, '') = 'INTERNAL_TRANSFER') AS internal
  FROM cashflow_vouchers_management m
 WHERE m.is_deleted = false AND m.source_type = ANY($4::text[])
   AND (m.trans_date BETWEEN $2::date AND $3::date OR m.voucher_code = ANY($1::text[]))
 ORDER BY m.trans_date, m.voucher_code
 LIMIT $5`;

/**
 * Hóa đơn $1 đã dùng ở phiếu dịch vụ ngoài $2: số đã cấn vào khoản nợ và mã các phiếu. Phiếu chỉ gắn hóa đơn mà chưa
 * cấn thì số bằng 0 nhưng vẫn có mã.
 */
export const WORK_OUTSIDE_INVOICES_SQL = `
SELECT x.invoice_id AS id, sum(x.amount)::float8 AS amount,
       array_agg(DISTINCT c.case_code ORDER BY c.case_code) AS cases
  FROM (SELECT a.source_id AS invoice_id, d.case_id, a.amount
          FROM finance_netoff_allocations a
          JOIN debts_garage d ON d.id = a.target_id
         WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT' AND ${LIVE('a')}
           AND a.source_id = ANY($1::uuid[])
        UNION ALL
        SELECT l.invoice_id, l.case_id, 0
          FROM case_invoice_links_garage l WHERE l.invoice_id = ANY($1::uuid[])) x
  JOIN cases_garage c ON c.id = x.case_id AND c.is_deleted = false
 WHERE x.case_id <> ALL($2::uuid[])
 GROUP BY x.invoice_id`;

/**
 * Dòng tiền $1 đã dùng ngoài các phiếu dịch vụ $2: phiếu thu chi đang gắn và phần cấn hóa đơn. Cùng một phiếu dịch vụ
 * mà có cả hai thì là một khoản tiền, lấy số lớn hơn. Hóa đơn của phiếu trong $2 không tính: đó là tiền của chính phiếu.
 * `invoicedOnly`: phần chỉ có cấn hóa đơn, chưa có phiếu thu chi.
 * Hóa đơn chưa gắn phiếu nào chỉ tính phần vượt các phiếu thu chi trên cùng dòng tiền.
 */
export const WORK_OUTSIDE_STATEMENTS_SQL = `
WITH vouchers AS (
  SELECT v.cashflow_management_id AS line_id, coalesce(s.case_id, v.case_id) AS case_id,
         coalesce(s.amount, v.amount) AS amount, v.voucher_code AS label
    FROM cashflow_vouchers_garage v
    LEFT JOIN cashflow_voucher_case_splits_garage s ON s.voucher_id = v.id AND s.is_deleted = false
   WHERE v.cashflow_management_id = ANY($1::uuid[]) AND v.is_deleted = false AND v.status <> 'CANCELLED'
), netted AS (
  SELECT a.source_id AS line_id, l.case_id, a.amount, i.invoice_no AS label
    FROM finance_netoff_allocations a
    JOIN finance_invoices i ON i.id = a.target_id
    LEFT JOIN LATERAL (
      SELECT x.case_id FROM case_invoice_links_garage x WHERE x.invoice_id = a.target_id
       ORDER BY (x.case_id = ANY($2::uuid[])) DESC, x.case_id LIMIT 1) l ON true
   WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE' AND ${LIVE('a')}
     AND a.source_id = ANY($1::uuid[])
), by_case AS (
  SELECT line_id, case_id, min(voucher_code) AS label,
         greatest(coalesce(sum(cash), 0), coalesce(sum(invoiced), 0)) AS amount, coalesce(sum(cash), 0) AS cash
    FROM (SELECT line_id, case_id, amount AS cash, NULL::numeric AS invoiced, label AS voucher_code FROM vouchers
          UNION ALL
          SELECT line_id, case_id, NULL, amount, NULL FROM netted WHERE case_id IS NOT NULL) u
   WHERE case_id IS NULL OR case_id <> ALL($2::uuid[])
   GROUP BY line_id, case_id
), loose AS (
  SELECT n.line_id, string_agg(DISTINCT n.label, ', ') AS label,
         sum(n.amount) - coalesce((SELECT sum(v.amount) FROM vouchers v WHERE v.line_id = n.line_id), 0) AS amount
    FROM netted n WHERE n.case_id IS NULL GROUP BY n.line_id
), uses AS (
  SELECT line_id, case_id, label, amount, cash FROM by_case
  UNION ALL
  SELECT line_id, NULL, label, amount, 0 FROM loose WHERE amount > 0
)
SELECT u.line_id AS id, sum(u.amount)::float8 AS amount, sum(u.amount - u.cash)::float8 AS "invoicedOnly",
       array_agg(DISTINCT coalesce(c.case_code, u.label)) AS cases
  FROM uses u LEFT JOIN cases_garage c ON c.id = u.case_id
 GROUP BY u.line_id`;

/** Tên bảo hiểm, phiếu có xuất hóa đơn hay không, tiền công và phụ tùng theo dòng báo giá. $1 id phiếu dịch vụ. */
export const WORK_CASE_FLAGS_SQL = `
SELECT c.id, coalesce(c.payer_name, '') AS insurer,
       (coalesce((q.detail->>'hasVatInvoice')::boolean, false)
        OR coalesce((q.detail->>'wantsInvoice')::boolean, false)) AS "issuesInvoice",
       coalesce(l.service, 0)::float8 AS service, coalesce(l.parts, 0)::float8 AS parts
  FROM cases_garage c
  LEFT JOIN LATERAL (
    SELECT sum(x.amount_before_tax) FILTER (WHERE x.product_type_code = 'DV') AS service,
           sum(x.amount_before_tax) FILTER (WHERE x.product_type_code IS DISTINCT FROM 'DV') AS parts
      FROM case_lines_garage x WHERE x.case_id = c.id AND x.external_deleted_at IS NULL) l ON true
  CROSS JOIN LATERAL (SELECT coalesce(c.quote_detail, c.source_snapshot->'quoteDetail') AS detail) q
 WHERE c.id = ANY($1::uuid[])`;

/**
 * Hóa đơn theo mã ghi trong file, có hoặc không kèm MST người bán. $1 mã, $2 chiều.
 * `room`: phần chưa cấn vào khoản nợ garage nào.
 */
export const WORK_FIND_INVOICES_SQL = `
SELECT DISTINCT k.idx::int AS idx, i.id, coalesce(i.seller_tax_code, '') AS "sellerTaxCode",
       (${AMOUNT.effective} - coalesce((SELECT sum(a.amount) FROM finance_netoff_allocations a
          WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT'
            AND a.source_id = i.id AND ${LIVE('a')}), 0))::float8 AS room
  FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS k(code, dir, idx)
  JOIN finance_invoices i ON i.is_deleted = false AND i.direction = k.dir
   AND k.code IN (concat_ws('-', nullif(i.serial_no, ''), i.invoice_no),
                  concat_ws('-', nullif(i.serial_no, ''), i.invoice_no, i.seller_tax_code))
  LEFT JOIN ${INVOICE_DEBT_AGG_SQL} debt ON debt.invoice_id = i.id`;

/** Khoản nợ hiện tại: số còn nợ và số chưa có hóa đơn. $1 id khoản. */
export const WORK_DEBT_ROOMS_SQL = `
SELECT d.id, d.balance_amount::float8 AS outstanding,
       (d.is_deleted = false AND d.status <> 'VOID' AND d.excluded = false) AS active,
       (d.original_amount - coalesce((SELECT sum(a.amount) FROM finance_netoff_allocations a
          WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT'
            AND a.target_id = d.id AND ${LIVE('a')}), 0))::float8 AS "invoiceNeed"
  FROM debts_garage d
 WHERE d.id = ANY($1::uuid[])`;

/** Các lần cấn hóa đơn của lô còn nguyên. $1 id lần cấn. */
export const WORK_ACTIVE_ALLOCATIONS_SQL = `
SELECT count(*)::int AS n FROM finance_netoff_allocations a
 WHERE a.id = ANY($1::uuid[]) AND a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT'
   AND ${LIVE('a')}`;

/** Liên kết $1 của phiếu $2 còn và hóa đơn không cấn vào khoản nào của phiếu. */
export const WORK_UNLINKABLE_SQL = `
SELECT EXISTS (
  SELECT 1 FROM case_invoice_links_garage l
   WHERE l.id = $1 AND l.case_id = $2
     AND NOT EXISTS (
       SELECT 1 FROM finance_netoff_allocations a
         JOIN debts_garage d ON d.id = a.target_id AND d.case_id = l.case_id
        WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT'
          AND a.source_id = l.invoice_id AND ${LIVE('a')})
) AS ok`;

/**
 * Cách một hóa đơn đang gắn với hạng mục: các lần cấn còn hiệu lực vào khoản nợ và liên kết với phiếu dịch vụ.
 * $1 phiếu, $2 hóa đơn, $3 khoản nợ (null khi hàng không có khoản), cùng độ dài; `idx` theo thứ tự đó.
 */
export const WORK_INVOICE_USES_SQL = `
SELECT k.idx::int AS idx, l.id AS "linkId", l.link_type AS "linkType", l.note,
       coalesce((SELECT json_agg(json_build_object('id', a.id, 'amount', a.amount::float8) ORDER BY a.id)
                   FROM finance_netoff_allocations a
                  WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT' AND ${LIVE('a')}
                    AND a.source_id = k.invoice_id AND a.target_id = k.debt_id), '[]') AS allocations
  FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) WITH ORDINALITY AS k(case_id, invoice_id, debt_id, idx)
  LEFT JOIN case_invoice_links_garage l ON l.case_id = k.case_id AND l.invoice_id = k.invoice_id`;
