import {
  INVOICE_DEBT_LIST_JOIN,
  INVOICE_REMAINING,
  NOT_PENDING_ADJUSTMENT,
} from './netoff-flow.sql';

const ACTIVE = `a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
   AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL`;

/** Dòng tiền đã phát sinh. $1 BANK/CASH, $2..$3 khoảng ngày, $4 chi nhánh đang chọn (null = mọi), $5 giới hạn. */
export const WEB_SOURCES_SQL = `
SELECT v.id, v.voucher_code AS code, to_char(v.trans_date, 'YYYY-MM-DD') AS date,
       coalesce(v.description, '') AS description,
       coalesce(nullif(v.correspondent_name, ''), v.partner_name, '') AS counterparty,
       v.correspondent_account AS "correspondentAccount",
       CASE v.voucher_type WHEN 'RECEIPT' THEN 'IN' ELSE 'OUT' END AS direction,
       coalesce(v.amount, 0)::float8 AS amount,
       coalesce(concat_ws(' ', b.bank_code, b.account_number), '') AS "bankAccount", coalesce(c.name, '') AS "cashBook",
       v.partner_id AS "partnerId", v.cashflow_purpose AS purpose,
       coalesce(v.branch_ids, '{}')::text[] AS "branchIds", nullif(trim(v.note), '') AS note
  FROM cashflow_vouchers_management v
  LEFT JOIN finance_bank_accounts b ON b.id = v.bank_account_id
  LEFT JOIN finance_cash_books c ON c.id = v.cash_book_id
 WHERE v.is_deleted = false AND v.status IN ('PAID', 'APPROVED') AND v.source_type = $1
   AND v.trans_date BETWEEN $2::date AND $3::date
   AND ($4::uuid IS NULL OR v.branch_id = $4::uuid OR $4::uuid = ANY(v.branch_ids))
 ORDER BY v.trans_date, v.voucher_code, v.id
 LIMIT $5`;

/** Hóa đơn hai chiều trong khoảng $2..$3, cộng hóa đơn $1 đang cấn. $4 giới hạn. */
export const WEB_INVOICES_SQL = `
SELECT i.id, concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code, coalesce(i.invoice_no, '') AS "invoiceNo",
       to_char(i.invoice_date, 'YYYY-MM-DD') AS date,
       CASE i.direction WHEN 'OUT' THEN 'IN' ELSE 'OUT' END AS direction,
       coalesce(CASE i.direction WHEN 'OUT' THEN coalesce(nullif(i.buyer_name, ''), i.buyer_personal_name)
                     ELSE i.seller_name END, '') AS party,
       coalesce(t.tax_code, '') AS "taxCode", p.id AS "partnerId",
       coalesce(i.total_amount, 0)::float8 AS total, ${INVOICE_REMAINING}::float8 AS open,
       (i.is_deleted = false AND ${NOT_PENDING_ADJUSTMENT}) AS usable,
       i.category_id AS "purposeId", nullif(trim(i.notes), '') AS note
  FROM finance_invoices i
  ${INVOICE_DEBT_LIST_JOIN}
  CROSS JOIN LATERAL (
    SELECT CASE i.direction WHEN 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END AS tax_code) t
  LEFT JOIN (
    SELECT DISTINCT ON (tax_code) tax_code, id FROM business_partners_management
     WHERE is_deleted = false AND tax_code <> '' ORDER BY tax_code, created_at, id) p ON p.tax_code = t.tax_code
 WHERE i.id = ANY($1::uuid[])
    OR (i.is_deleted = false AND i.invoice_date BETWEEN $2::date AND $3::date)
 ORDER BY i.invoice_date, i.serial_no, i.invoice_no, i.id
 LIMIT $4`;

/** Số đã cấn vào hóa đơn $1 bằng dòng tiền ngoài $2. Chỉ trả tổng, không lộ dòng tiền. */
export const WEB_ELSEWHERE_SQL = `
SELECT a.target_id AS id, sum(a.amount)::float8 AS amount
  FROM finance_netoff_allocations a
 WHERE ${ACTIVE} AND a.target_id = ANY($1::uuid[]) AND a.source_id <> ALL($2::uuid[])
 GROUP BY a.target_id`;

export interface GaragePairRow {
  sourceId: string;
  invoiceId: string;
  caseId: string;
  caseCode: string;
}

/**
 * Cặp dòng tiền và hóa đơn do phiếu dịch vụ tạo: dòng tiền có phiếu thu chi garage còn hiệu lực, và hóa đơn gắn cùng
 * phiếu dịch vụ đó. $1 id dòng tiền.
 */
export const GARAGE_PAIRS_SQL = `
SELECT DISTINCT ON (a.source_id, a.target_id)
       a.source_id AS "sourceId", a.target_id AS "invoiceId", k.id AS "caseId", k.case_code AS "caseCode"
  FROM finance_netoff_allocations a
  JOIN cashflow_vouchers_garage g
    ON g.cashflow_management_id = a.source_id AND g.is_deleted = false AND g.status <> 'CANCELLED'
  LEFT JOIN cashflow_voucher_case_splits_garage s ON s.voucher_id = g.id AND s.is_deleted = false
  JOIN case_invoice_links_garage l ON l.case_id = coalesce(s.case_id, g.case_id) AND l.invoice_id = a.target_id
  JOIN cases_garage k ON k.id = l.case_id AND k.is_deleted = false
 WHERE ${ACTIVE} AND a.source_id = ANY($1::uuid[])
 ORDER BY a.source_id, a.target_id, k.case_code`;

/** Phiên còn ô chưa ghi của $1, chi nhánh $2 (null = mọi chi nhánh). Không đọc \`snapshot\` vì nặng. */
export const FINANCE_WEB_SESSIONS_SQL = `
SELECT b.id, b.source_type AS "sourceType", to_char(b.date_from, 'YYYY-MM-DD') AS "dateFrom",
       to_char(b.date_to, 'YYYY-MM-DD') AS "dateTo", b.draft, b.updated_at AS "savedAt"
  FROM reconciliation_batches_finance b
 WHERE b.kind = 'EXPORT' AND b.channel = 'WEB' AND b.actor_id = $1
   AND b.branch_id IS NOT DISTINCT FROM $2::uuid
   AND b.source_type = ANY($3::text[]) AND jsonb_array_length(b.draft) > 0
 ORDER BY b.updated_at DESC
 LIMIT 50`;
