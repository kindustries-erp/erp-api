/**
 * Chiều bank → phiếu dịch vụ garage cho đồ thị truy vết dòng sao kê.
 * Phiếu dịch vụ nối với sao kê qua `kgara_case_settlements.bank_transaction_id`
 * (phiếu thu gắn sao kê, cấn trừ), không nhất thiết có hóa đơn.
 */

/** Phiếu dịch vụ có settlement trỏ vào dòng sao kê (bỏ phiếu đã xóa mềm bên KGara). */
export const BANK_GARAGE_CASE_SQL = `
  SELECT c.id, c.so_chung_tu, c.bien_so_xe, c.khach_hang_name, c.tien_co_thue, c.doanh_thu,
         c.tinh_trang_dich_vu, c.ten_tinh_trang_dich_vu, c.ngay_phat_sinh,
         SUM(s.amount) AS settled_amount,
         BOOL_OR(s.settlement_type = 'RECEIPT') AS is_receipt
  FROM kgara_case_settlements s
  JOIN kgara_cases c ON c.id = s.case_id
  WHERE s.bank_transaction_id = $1 AND c.kgara_deleted_at IS NULL
  GROUP BY c.id`;

export interface BankGarageCaseRow {
  id: string;
  so_chung_tu: string | null;
  bien_so_xe: string | null;
  khach_hang_name: string | null;
  tien_co_thue: string | number | null;
  doanh_thu: string | number | null;
  tinh_trang_dich_vu: number | null;
  ten_tinh_trang_dich_vu: string | null;
  ngay_phat_sinh: string | Date | null;
  settled_amount: string | number | null;
  is_receipt: boolean | null;
}

/** Id cạnh trùng với `expandGarageCaseNode` để hai chiều gặp nhau không tạo cạnh đôi. */
export const bankCaseEdgeId = (caseId: string, txnId: string): string =>
  `e-case-${caseId}-txn-${txnId}`;

export function bankCaseEdgeLabel(
  settledAmount: number,
  isReceipt: boolean,
): string {
  const money = settledAmount.toLocaleString('vi-VN');
  return isReceipt ? `Thu trực tiếp: ${money} ₫` : `Chi trực tiếp: ${money} ₫`;
}

export function garageCaseStatus(r: BankGarageCaseRow): {
  status: string;
  statusVariant: 'default' | 'danger' | 'secondary';
} {
  const status =
    r.ten_tinh_trang_dich_vu ||
    (r.tinh_trang_dich_vu === 3
      ? 'Hoàn tất'
      : r.tinh_trang_dich_vu === 9
        ? 'Đã hủy'
        : 'Đang xử lý');
  const statusVariant =
    r.tinh_trang_dich_vu === 3
      ? 'default'
      : r.tinh_trang_dich_vu === 9
        ? 'danger'
        : 'secondary';
  return { status, statusVariant };
}
