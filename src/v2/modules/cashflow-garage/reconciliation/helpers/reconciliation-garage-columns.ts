export const RECONCILIATION_GARAGE_SHEET = 'Đối chiếu';
export const RECONCILIATION_GARAGE_META_SHEET = '_ma_lo';

/** Dòng trống cuối file (điền Mã PDV tay). */
export const RECONCILIATION_GARAGE_SPARE_ROWS = 300;
/** Phiếu tối đa một lần mở trang đối soát; cả năm 2026 khoảng 760 phiếu. */
export const RECONCILIATION_GARAGE_WEB_MAX_CASES = 2000;
export const RECONCILIATION_GARAGE_MAX_ROWS = 10_000;
/** Trần mỗi sheet nguồn (Thu chi, HĐ đầu ra, HĐ đầu vào, Sao kê) và sheet Đối soát. */
export const RECONCILIATION_GARAGE_MAX_SOURCE_ROWS = 10_000;

/**
 * Cột nhập: hệ thống đọc lại các cột này theo tiêu đề (file cũ có thêm cột khác vẫn đọc được).
 * Cột khóa là Mã PDV, Mã phiếu và Khóa dòng; cột còn lại kế toán điền.
 */
export const RECONCILIATION_GARAGE_COLUMNS = [
  { key: 'caseCode', header: 'Mã PDV', width: 18, locked: true },
  { key: 'type', header: 'Loại', width: 8, locked: false },
  { key: 'date', header: 'Ngày', width: 12, locked: false },
  { key: 'payer', header: 'Bên trả', width: 10, locked: false },
  { key: 'partner', header: 'Đối tượng', width: 28, locked: false },
  { key: 'amount', header: 'Số tiền', width: 16, locked: false },
  { key: 'method', header: 'Phương thức', width: 18, locked: false },
  { key: 'managementCode', header: 'Mã dòng tiền', width: 22, locked: false },
  { key: 'content', header: 'Nội dung', width: 28, locked: false },
  { key: 'status', header: 'Trạng thái', width: 14, locked: false },
  { key: 'note', header: 'Ghi chú', width: 32, locked: false },
  { key: 'voucherCode', header: 'Mã phiếu', width: 20, locked: true },
  { key: 'rowKey', header: 'Khóa dòng', width: 8, locked: true },
] as const;

export type ReconciliationGarageColumnKey =
  (typeof RECONCILIATION_GARAGE_COLUMNS)[number]['key'];

/** Cột kế toán điền (so sánh với phiếu có sẵn, đọc thành phiếu mới). */
export const RECONCILIATION_GARAGE_EDITABLE_KEYS =
  RECONCILIATION_GARAGE_COLUMNS.filter((c) => !c.locked).map((c) => c.key);
