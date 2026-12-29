/**
 * Phiếu garage chỉ gắn dòng tiền `m` ở dữ liệu V1 (cùng id phiếu), chưa gắn ở V2; $2 là phiếu đang xét. Dùng tiếp
 * dòng này thì một khoản tiền bị ghi hai lần. Chỉ đọc. Để riêng file vì là ngoại lệ của ranh giới V2 ↔ V1.
 */
export const LEGACY_STATEMENT_VOUCHER = `
(SELECT v.voucher_code FROM kgara_cashflow_vouchers k
   JOIN cashflow_vouchers_garage v ON v.id = k.id AND v.is_deleted = false AND v.status <> 'CANCELLED'
  WHERE k.erp_bank_transaction_id = m.id AND v.cashflow_management_id IS NULL
    AND v.id IS DISTINCT FROM $2::uuid
  ORDER BY v.voucher_code LIMIT 1)`;
