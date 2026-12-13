const SOURCE_SELECT = `
SELECT v.id, v.voucher_code AS code, to_char(v.trans_date, 'YYYY-MM-DD') AS date,
       coalesce(v.description, '') AS description,
       coalesce(v.correspondent_name, v.partner_name, '') AS counterparty,
       CASE v.voucher_type WHEN 'RECEIPT' THEN v.amount ELSE 0 END::float8 AS money_in,
       CASE v.voucher_type WHEN 'PAYMENT' THEN v.amount ELSE 0 END::float8 AS money_out,
       v.partner_id, v.cashflow_classification AS classification,
       v.cashflow_purpose AS purpose, coalesce(v.branch_ids, '{}') AS branch_ids, v.note
  FROM cashflow_vouchers_management v`;

/**
 * Dòng tiền đã phát sinh trong phạm vi xuất. $1 BANK/CASH, $2 tài khoản/sổ quỹ (null = mọi),
 * $3 từ ngày, $4 đến ngày, $5 chi nhánh header (null = mọi).
 */
export const EXPORT_SOURCES_SQL = `${SOURCE_SELECT}
 WHERE v.is_deleted = false AND v.status IN ('PAID', 'APPROVED')
   AND v.source_type = $1
   AND ($2::uuid IS NULL OR coalesce(v.bank_account_id, v.cash_book_id) = $2::uuid)
   AND v.trans_date BETWEEN $3::date AND $4::date
   AND ($5::uuid IS NULL OR v.branch_id = $5::uuid OR $5::uuid = ANY(v.branch_ids))
 ORDER BY v.trans_date, v.voucher_code
 LIMIT 5001`;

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

const REMAINING = `
   (coalesce(i.total_amount, 0)
    - coalesce((SELECT sum(n.net_off_amount) FROM erp_invoice_voucher_netoff n
                 WHERE n.invoice_id = i.id), 0)
    - coalesce((SELECT sum(a.offset_amount) FROM erp_invoice_adjustment_netoff a
                 WHERE a.original_invoice_id = i.id), 0))`;

const INVOICE_SELECT = `
SELECT i.id, CASE i.direction WHEN 'OUT' THEN 'IN' ELSE 'OUT' END AS cash_direction,
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code,
       CASE i.direction WHEN 'OUT' THEN i.buyer_name ELSE i.seller_name END AS partner_name,
       ${REMAINING}::float8 AS remaining
  FROM erp_invoices i`;

/**
 * Hóa đơn cho dropdown: còn dư, phát hành từ 12 tháng trước $2 đến 30 ngày sau $3,
 * cộng hóa đơn đang cấn trên các dòng xuất ($1).
 */
export const EXPORT_INVOICES_SQL = `${INVOICE_SELECT}
 WHERE i.id = ANY($1::uuid[])
    OR (i.is_deleted = false
        AND coalesce(i.tax_invoice_status, 0) NOT IN (3, 4, 6)
        AND i.total_amount > 0
        AND i.invoice_date BETWEEN $2::date - interval '12 months' AND $3::date + 30
        AND ${REMAINING} > 0)
 ORDER BY partner_name, i.invoice_date, i.id
 LIMIT 10001`;

/** Hóa đơn gõ tay. $1 text[] "ký hiệu-số". */
export const INVOICES_BY_CODE_SQL = `
SELECT i.id, CASE i.direction WHEN 'OUT' THEN 'IN' ELSE 'OUT' END AS cash_direction,
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code
  FROM erp_invoices i
 WHERE i.is_deleted = false
   AND concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) = ANY($1::text[])`;

export const PARTNER_OPTIONS_SQL = `
SELECT id, concat_ws(' · ', nullif(tax_code, ''), name) AS label
  FROM erp_business_partners WHERE is_deleted = false
 ORDER BY name, id`;

export const BRANCH_OPTIONS_SQL = `
SELECT id, name AS label FROM branches_management
 WHERE is_deleted = false ORDER BY name, id`;
