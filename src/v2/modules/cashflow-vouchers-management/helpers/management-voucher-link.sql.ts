/**
 * Dòng tiền V2 (sao kê/sổ quỹ) trong phạm vi chi nhánh: $1 uuid[] id, $2 chi nhánh header (null = mọi chi nhánh).
 * Bản khóa dùng `FOR UPDATE` (link/gỡ link), bản đọc dùng cho gợi ý và kiểm quyền nguồn.
 */
const MANAGEMENT_VOUCHER_SELECT = `
SELECT v.id, v.voucher_code, v.source_type, v.description,
       CASE v.voucher_type WHEN 'RECEIPT' THEN 'IN' ELSE 'OUT' END AS direction,
       coalesce(v.amount, 0)::float8 AS amount,
       to_char(v.trans_date, 'YYYY-MM-DD') AS trans_date,
       v.partner_id, coalesce(v.branch_ids, '{}') AS branch_ids
  FROM cashflow_vouchers_management v
 WHERE v.id = ANY($1::uuid[]) AND v.is_deleted = false
   AND ($2::uuid IS NULL OR v.branch_id = $2::uuid OR $2::uuid = ANY(v.branch_ids))
 ORDER BY v.id`;

export const READ_MANAGEMENT_VOUCHERS_SQL = MANAGEMENT_VOUCHER_SELECT;
export const LOCK_MANAGEMENT_VOUCHERS_SQL = `${MANAGEMENT_VOUCHER_SELECT}
   FOR UPDATE OF v`;
