import { cashflowSearchCondition } from '@/v2/modules/cashflow-vouchers-management/helpers/cashflow-search.sql';

/**
 * Dòng tiền đang cấn với một hóa đơn, ở V1 hoặc còn hiệu lực trong sổ V2. Chỉ lấy dòng có bản V2
 * để orchestrator khóa được. $1 id hóa đơn.
 */
export const TARGET_SOURCE_IDS_SQL = `
SELECT v.id FROM cashflow_vouchers_management v
 WHERE v.id IN (
   SELECT n.bank_transaction_id FROM erp_invoice_voucher_netoff n
    WHERE n.invoice_id = $1::uuid
   UNION
   SELECT a.source_id FROM finance_netoff_allocations a
    WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
      AND a.target_id = $1::uuid
      AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL)`;

/** Phân bổ còn hiệu lực của một hóa đơn kèm thông tin dòng tiền. $1 id hóa đơn. */
export const TARGET_ALLOCATIONS_SQL = `
SELECT al.id, al.source_id, al.amount::float8 AS amount, al.origin,
       v.source_type, v.voucher_code AS code,
       to_char(v.trans_date, 'YYYY-MM-DD') AS trans_date,
       coalesce(nullif(v.note, ''), v.description, '') AS description,
       (coalesce(v.amount, 0) - coalesce((SELECT sum(n.net_off_amount) FROM erp_invoice_voucher_netoff n
                    WHERE n.bank_transaction_id = v.id), 0))::float8 AS source_remaining
  FROM finance_netoff_allocations al
  JOIN cashflow_vouchers_management v ON v.id = al.source_id
 WHERE al.source_type = 'CASHFLOW' AND al.target_type = 'INVOICE'
   AND al.target_id = $1::uuid
   AND al.reversed_at IS NULL AND al.reversal_of_id IS NULL
 ORDER BY v.trans_date, al.created_at, al.id`;

/** Một hóa đơn đích để đọc (không khóa): cùng cột với bản khóa, thêm số đã cấn và đối tác. $1 id. */
export const TARGET_INVOICE_SQL = `
SELECT i.id,
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code,
       i.invoice_no, to_char(i.invoice_date, 'YYYY-MM-DD') AS issue_date,
       CASE i.direction WHEN 'OUT' THEN 'IN' ELSE 'OUT' END AS cash_direction,
       coalesce(i.total_amount, 0)::float8 AS total_amount,
       i.tax_invoice_status, i.is_deleted,
       coalesce((SELECT sum(a.offset_amount) FROM erp_invoice_adjustment_netoff a
                  WHERE a.original_invoice_id = i.id), 0)::float8 AS offset_amount,
       coalesce((SELECT sum(n.net_off_amount) FROM erp_invoice_voucher_netoff n
                  WHERE n.invoice_id = i.id), 0)::float8 AS used_amount,
       p.id AS partner_id
  FROM erp_invoices i
  LEFT JOIN LATERAL (
    SELECT bp.id FROM erp_business_partners bp
     WHERE bp.is_deleted = false
       AND bp.tax_code = CASE i.direction WHEN 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END
     LIMIT 1
  ) p ON true
 WHERE i.id = $1::uuid`;

/**
 * Dòng tiền còn dư để cấn vào một hóa đơn: đúng chiều, đã phát sinh, có bản V1, chưa cấn với hóa
 * đơn này. Không tìm thì chỉ lấy dòng có dấu hiệu khớp (đối tác, số tiền lệch ≤ 5%, số HĐ trong
 * diễn giải) quanh ngày hóa đơn.
 * $1 chiều tiền, $2 text[] nguồn, $3 chi nhánh header, $4 id hóa đơn, $5 ngày HĐ, $6 đối tác,
 * $7 số HĐ còn phải cấn, $8 số HĐ, $9 mẫu ILIKE, $10 mẫu số tiền.
 */
export const TARGET_CANDIDATES_SQL = `
SELECT v.id, v.source_type, v.voucher_code AS code,
       to_char(v.trans_date, 'YYYY-MM-DD') AS trans_date,
       v.description,
       coalesce(nullif(v.note, ''), v.description, '') AS label,
       coalesce(nullif(v.partner_name, ''), v.correspondent_name) AS partner_name,
       v.partner_id, coalesce(v.amount, 0)::float8 AS amount,
       (coalesce(v.amount, 0) - u.used)::float8 AS remaining
  FROM cashflow_vouchers_management v
 CROSS JOIN LATERAL (
    SELECT coalesce(sum(n.net_off_amount), 0) AS used
      FROM erp_invoice_voucher_netoff n WHERE n.bank_transaction_id = v.id
  ) u
 WHERE v.is_deleted = false
   AND v.status IN ('PAID', 'APPROVED')
   AND CASE v.voucher_type WHEN 'RECEIPT' THEN 'IN' ELSE 'OUT' END = $1::text
   AND v.source_type = ANY($2::text[])
   AND ($3::uuid IS NULL OR v.branch_id = $3::uuid OR $3::uuid = ANY(v.branch_ids))
   AND coalesce(v.amount, 0) - u.used > 0
   AND EXISTS (SELECT 1 FROM erp_bank_transactions t WHERE t.id = v.id AND t.is_deleted = false)
   AND NOT EXISTS (SELECT 1 FROM erp_invoice_voucher_netoff n
                    WHERE n.bank_transaction_id = v.id AND n.invoice_id = $4::uuid)
   AND CASE WHEN $9::text IS NULL THEN
         v.trans_date BETWEEN $5::date - 30 AND $5::date + 365
         AND (($6::uuid IS NOT NULL AND v.partner_id = $6::uuid)
              OR abs(coalesce(v.amount, 0) - u.used - $7::numeric) <= $7::numeric * 0.05
              OR ($8::text ~ '^[0-9]{3,}$'
                  AND coalesce(v.description, '') ~ ('(^|\\D)0*' || ltrim($8::text, '0') || '(\\D|$)')))
       ELSE ${cashflowSearchCondition({ text: '$9', amount: '$10' })}
       END
 ORDER BY v.trans_date DESC, v.id
 LIMIT 300`;
