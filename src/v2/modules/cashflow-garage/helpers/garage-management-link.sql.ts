/**
 * Khóa dòng tiền V2 (sao kê/sổ quỹ) để gắn phiếu thu chi garage. $1 id dòng tiền.
 * `used_by_others`: tổng tiền các phiếu garage khác (chưa hủy, chưa xóa) đang gắn cùng dòng, trừ phiếu $2.
 */
export const LOCK_MANAGEMENT_FOR_GARAGE_SQL = `
SELECT v.id, v.voucher_code, v.source_type, v.voucher_type,
       coalesce(v.amount, 0)::float8 AS amount,
       v.branch_id, coalesce(v.branch_ids, '{}') AS branch_ids,
       coalesce((SELECT sum(g.amount) FROM cashflow_vouchers_garage g
                  WHERE g.cashflow_management_id = v.id AND g.id <> $2::uuid
                    AND g.is_deleted = false AND g.status <> 'CANCELLED'), 0)::float8 AS used_by_others
  FROM cashflow_vouchers_management v
 WHERE v.id = $1::uuid AND v.is_deleted = false
   FOR UPDATE OF v`;
