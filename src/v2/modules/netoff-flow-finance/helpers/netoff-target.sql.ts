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
       coalesce(nullif(v.note, ''), v.description, '') AS description
  FROM finance_netoff_allocations al
  JOIN cashflow_vouchers_management v ON v.id = al.source_id
 WHERE al.source_type = 'CASHFLOW' AND al.target_type = 'INVOICE'
   AND al.target_id = $1::uuid
   AND al.reversed_at IS NULL AND al.reversal_of_id IS NULL
 ORDER BY v.trans_date, al.created_at, al.id`;
