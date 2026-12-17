import { CASE_PNL_COLUMNS } from '@/v2/modules/cases-garage/export/period-report-workbook.columns';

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

/** Khóa dòng của dòng PDV (`CASE:<id>`): chỉ để xem, hệ thống bỏ qua khi đọc file. */
export const GARAGE_RECON_CASE_ROW_PREFIX = 'CASE:';

/**
 * Cột nhập: hệ thống đọc lại các cột này theo tiêu đề (file cũ có thêm cột khác vẫn đọc được).
 * Cột khóa là Mã PDV, Mã phiếu và Khóa dòng; cột còn lại kế toán điền.
 */
export const GARAGE_RECON_COLUMNS = [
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

export type GarageReconColumnKey = (typeof GARAGE_RECON_COLUMNS)[number]['key'];

/** Một cột của sheet Đối chiếu. `view`: cột "Chi tiết trong kỳ" chỉ điền ở dòng PDV, không đọc lại. */
export interface GarageReconSheetColumn {
  key: string;
  header: string;
  width: number;
  locked: boolean;
  view: boolean;
  numFmt?: string;
}

/** Dòng sheet: cột nhập theo `GarageReconColumnKey`, cột xem theo key của `CASE_PNL_COLUMNS`. */
export type GarageReconSheetRow = Partial<
  Record<string, string | number | null>
>;

const inputColumn = (key: GarageReconColumnKey): GarageReconSheetColumn => {
  const c = GARAGE_RECON_COLUMNS.find((x) => x.key === key)!;
  return {
    ...c,
    view: false,
    numFmt: key === 'amount' ? '#,##0.##' : undefined,
  };
};

/**
 * Bố cục sheet: cột y như sheet "Chi tiết trong kỳ" của báo cáo garage (cột Số phiếu là Mã PDV),
 * cột hóa đơn đã gắn, rồi các ô điền phiếu thu chi, Mã phiếu và Khóa dòng (ẩn).
 */
export const GARAGE_RECON_SHEET_COLUMNS: GarageReconSheetColumn[] = [
  ...CASE_PNL_COLUMNS.map((c) =>
    c.key === 'caseCode'
      ? inputColumn('caseCode')
      : {
          key: c.key,
          header: c.header,
          width: c.width,
          locked: true,
          view: true,
          numFmt: c.style?.numFmt,
        },
  ),
  {
    key: 'linkedInvoices',
    header: 'Hóa đơn đã gắn',
    width: 26,
    locked: true,
    view: true,
  },
  ...GARAGE_RECON_COLUMNS.filter((c) => c.key !== 'caseCode').map((c) =>
    inputColumn(c.key),
  ),
];

/** Cột kế toán điền (so sánh với phiếu có sẵn, đọc thành phiếu mới). */
export const GARAGE_RECON_EDITABLE_KEYS = GARAGE_RECON_COLUMNS.filter(
  (c) => !c.locked,
).map((c) => c.key);

/** Cột khóa của dòng phiếu: dòng có khóa mà sửa các ô này thì bị từ chối. */
export const GARAGE_RECON_CASE_LOCKED_KEYS = [
  'caseCode',
  'voucherCode',
] as const satisfies readonly GarageReconColumnKey[];

/** Chữ cột trên sheet Đối chiếu (A, B, ..., AA). */
export function garageReconColumnLetter(key: string): string {
  let n = GARAGE_RECON_SHEET_COLUMNS.findIndex((c) => c.key === key) + 1;
  if (n < 1) throw new Error(`Cột đối chiếu không tồn tại: ${key}`);
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Dòng PDV (khóa dòng `CASE:`), không phải dòng phiếu. */
export const isGarageReconCaseRowKey = (value: unknown): boolean =>
  typeof value === 'string' &&
  value.trim().toUpperCase().startsWith(GARAGE_RECON_CASE_ROW_PREFIX);
