export const RECON_SHEET = 'Đối chiếu';
export const RECON_META_SHEET = '_ma_lo';
export const RECON_LIST_SHEET = 'DanhMuc';

/** Số dòng trống được cài sẵn dropdown phía dưới dữ liệu. */
export const RECON_SPARE_ROWS = 500;
export const RECON_MAX_ROWS = 5000;
export const RECON_MAX_INVOICES = 10000;
export const RECON_MAX_FILE_BYTES = 10 * 1024 * 1024;

export const RECON_COLUMNS = [
  { key: 'code', header: 'Mã dòng tiền', width: 22, locked: true },
  { key: 'date', header: 'Ngày', width: 12, locked: true },
  { key: 'description', header: 'Diễn giải', width: 48, locked: true },
  { key: 'counterparty', header: 'Đối ứng', width: 28, locked: true },
  { key: 'moneyIn', header: 'Thu', width: 16, locked: true },
  { key: 'moneyOut', header: 'Chi', width: 16, locked: true },
  { key: 'netted', header: 'Đã cấn', width: 16, locked: true },
  { key: 'remaining', header: 'Còn lại', width: 16, locked: true },
  { key: 'invoice', header: 'Hóa đơn', width: 52, locked: false },
  { key: 'amount', header: 'Số tiền cấn trừ', width: 18, locked: false },
  { key: 'netNote', header: 'Ghi chú cấn trừ', width: 28, locked: false },
  { key: 'partner', header: 'Đối tác', width: 40, locked: false },
  { key: 'classification', header: 'Phân loại', width: 24, locked: false },
  { key: 'purpose', header: 'Mục đích', width: 28, locked: false },
  { key: 'branch', header: 'Chi nhánh', width: 24, locked: false },
  { key: 'note', header: 'Ghi chú', width: 32, locked: false },
  { key: 'rowKey', header: 'Khóa dòng', width: 8, locked: true },
] as const;

export type ReconColumnKey = (typeof RECON_COLUMNS)[number]['key'];
export type ReconSheetRow = Partial<
  Record<ReconColumnKey, string | number | null>
>;

export function reconColumnLetter(key: ReconColumnKey): string {
  return String.fromCharCode(
    65 + RECON_COLUMNS.findIndex((c) => c.key === key),
  );
}
