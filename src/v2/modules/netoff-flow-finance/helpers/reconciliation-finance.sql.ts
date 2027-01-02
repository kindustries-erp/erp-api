const SOURCE_SELECT = `
SELECT v.id, v.voucher_code AS code, to_char(v.trans_date, 'YYYY-MM-DD') AS date,
       coalesce(v.description, '') AS description,
       coalesce(v.correspondent_name, v.partner_name, '') AS counterparty,
       CASE v.voucher_type WHEN 'RECEIPT' THEN v.amount ELSE 0 END::float8 AS money_in,
       CASE v.voucher_type WHEN 'PAYMENT' THEN v.amount ELSE 0 END::float8 AS money_out,
       v.partner_id, v.cashflow_classification AS classification,
       v.cashflow_purpose AS purpose, coalesce(v.branch_ids, '{}') AS branch_ids, v.note
  FROM cashflow_vouchers_management v`;

export const SOURCES_BY_ID_SQL = `${SOURCE_SELECT}
 WHERE v.id = ANY($1::uuid[])`;

/** Phân bổ còn hiệu lực theo cặp (kèm id từng dòng sổ để đảo). $1 uuid[] dòng tiền. */
export const ACTIVE_PAIRS_SQL = `
SELECT source_id, target_id, sum(amount)::float8 AS amount,
       array_agg(id) AS ids, max(note) AS note
  FROM finance_netoff_allocations
 WHERE source_type = 'CASHFLOW' AND target_type = 'INVOICE'
   AND source_id = ANY($1::uuid[])
   AND reversed_at IS NULL AND reversal_of_id IS NULL
 GROUP BY source_id, target_id
 ORDER BY source_id, target_id`;

export const PARTNER_OPTIONS_SQL = `
SELECT id, concat_ws(' · ', nullif(tax_code, ''), name) AS label
  FROM business_partners_management WHERE is_deleted = false
 ORDER BY name, id`;

export const BRANCH_OPTIONS_SQL = `
SELECT id, name AS label FROM branches_management
 WHERE is_deleted = false ORDER BY name, id`;

/** Mục đích và ghi chú hiện tại của các hóa đơn $1. */
export const INVOICES_BY_ID_SQL = `
SELECT i.id, i.category_id AS "purposeId", nullif(trim(i.notes), '') AS note
  FROM finance_invoices i
 WHERE i.is_deleted = false AND i.id = ANY($1::uuid[])`;
