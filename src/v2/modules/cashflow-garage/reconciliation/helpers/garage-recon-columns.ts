export const GARAGE_RECON_SHEET = 'Đối chiếu';
export const GARAGE_RECON_META_SHEET = '_ma_lo';
export const GARAGE_RECON_LIST_SHEET = 'DanhMuc';

/** Dòng trống cài sẵn dưới mỗi PDV để điền khoản mới. */
export const GARAGE_RECON_BLANK_PER_CASE = 2;
/** Dòng trống cuối file (điền Mã PDV tay). */
export const GARAGE_RECON_SPARE_ROWS = 300;
export const GARAGE_RECON_MAX_CASES = 2000;
export const GARAGE_RECON_MAX_ROWS = 5000;
export const GARAGE_RECON_MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Cột khóa (xám) là thông tin PDV và mã phiếu; cột còn lại kế toán điền. */
export const GARAGE_RECON_COLUMNS = [
  { key: 'caseCode', header: 'Mã PDV', width: 18, locked: true },
  { key: 'plate', header: 'Biển số', width: 12, locked: true },
  { key: 'customer', header: 'Khách hàng', width: 28, locked: true },
  { key: 'caseDate', header: 'Ngày PDV', width: 12, locked: true },
  { key: 'caseTotal', header: 'Tổng tiền PDV', width: 16, locked: true },
  { key: 'received', header: 'Đã thu', width: 16, locked: true },
  { key: 'outstanding', header: 'Còn phải thu', width: 16, locked: true },
  { key: 'voucherCode', header: 'Mã phiếu', width: 20, locked: true },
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
  { key: 'rowKey', header: 'Khóa dòng', width: 8, locked: true },
] as const;

export type GarageReconColumnKey = (typeof GARAGE_RECON_COLUMNS)[number]['key'];
export type GarageReconSheetRow = Partial<
  Record<GarageReconColumnKey, string | number | null>
>;

/** Cột kế toán điền (so sánh với phiếu có sẵn, đọc thành phiếu mới). */
export const GARAGE_RECON_EDITABLE_KEYS = GARAGE_RECON_COLUMNS.filter(
  (c) => !c.locked,
).map((c) => c.key);

/** Cột khóa của PDV: dòng có khóa mà sửa các ô này thì bị từ chối. */
export const GARAGE_RECON_CASE_LOCKED_KEYS = [
  'caseCode',
  'plate',
  'customer',
  'caseDate',
  'caseTotal',
  'received',
  'outstanding',
  'voucherCode',
] as const satisfies readonly GarageReconColumnKey[];

export function garageReconColumnLetter(key: GarageReconColumnKey): string {
  return String.fromCharCode(
    65 + GARAGE_RECON_COLUMNS.findIndex((c) => c.key === key),
  );
}
