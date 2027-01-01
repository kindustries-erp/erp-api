import {
  getExcelColumnLetter,
  type ExcelReportColumnDef,
} from '@/v2/modules/cases-garage/export/excel/excel-layout.helper';
import { CASE_PNL_COLUMNS } from '@/v2/modules/cases-garage/export/period-report-workbook.columns';

export const RECONCILIATION_GARAGE_SHEET = 'Đối chiếu';
export const RECONCILIATION_GARAGE_META_SHEET = '_ma_lo';
export const RECONCILIATION_GARAGE_LIST_SHEET = 'DanhMuc';

/** Dòng trống cài sẵn dưới mỗi PDV để điền khoản mới. */
export const RECONCILIATION_GARAGE_BLANK_PER_CASE = 1;
/** Dòng trống cuối file (điền Mã PDV tay). */
export const RECONCILIATION_GARAGE_SPARE_ROWS = 300;
/** Phiếu tối đa một lần mở trang đối soát; cả năm 2026 khoảng 760 phiếu. */
export const RECONCILIATION_GARAGE_WEB_MAX_CASES = 2000;
export const RECONCILIATION_GARAGE_MAX_CASES = 2000;
export const RECONCILIATION_GARAGE_MAX_ROWS = 10_000;
/** Trần mỗi sheet nguồn (Thu chi, HĐ đầu ra, HĐ đầu vào, Sao kê) và sheet Đối soát. */
export const RECONCILIATION_GARAGE_MAX_SOURCE_ROWS = 10_000;
export const RECONCILIATION_GARAGE_MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Khóa dòng của dòng PDV (`CASE:<id>`): chỉ để xem, hệ thống bỏ qua khi đọc file. */
export const RECONCILIATION_GARAGE_CASE_ROW_PREFIX = 'CASE:';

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

/**
 * Một cột của sheet Đối chiếu. `zone`: `fill` là vùng kế toán điền (đầu sheet), `view` là thông tin PDV
 * chỉ để xem (cột "Chi tiết trong kỳ" và hóa đơn đã gắn), hệ thống không đọc lại.
 */
export interface ReconciliationGarageSheetColumn extends ExcelReportColumnDef {
  locked: boolean;
  zone: 'fill' | 'view';
}

/** Dòng sheet: cột nhập theo `ReconciliationGarageColumnKey`, cột xem theo key của `CASE_PNL_COLUMNS`. */
export type ReconciliationGarageSheetRow = Partial<
  Record<string, string | number | null>
>;

const fillColumn = (
  key: ReconciliationGarageColumnKey,
): ReconciliationGarageSheetColumn => {
  const c = RECONCILIATION_GARAGE_COLUMNS.find((x) => x.key === key)!;
  return {
    key: c.key,
    header: c.header,
    width: c.width,
    locked: c.locked,
    zone: 'fill',
    align: key === 'amount' ? 'right' : 'left',
    style: key === 'amount' ? { numFmt: '#,##0.##' } : undefined,
  };
};

const pnlColumn = (
  c: ExcelReportColumnDef,
): ReconciliationGarageSheetColumn => ({
  ...c,
  locked: true,
  zone: 'view',
});

/**
 * Bố cục sheet: STT, Mã PDV, các ô điền phiếu thu chi, Mã phiếu, Khóa dòng (ẩn) là vùng điền;
 * tiếp theo là vùng chỉ xem: hóa đơn đã gắn rồi các cột của sheet "Chi tiết trong kỳ" (Biển số → Chi nhánh).
 */
export const RECONCILIATION_GARAGE_SHEET_COLUMNS: ReconciliationGarageSheetColumn[] =
  [
    { ...pnlColumn(CASE_PNL_COLUMNS[0]), zone: 'fill' },
    ...RECONCILIATION_GARAGE_COLUMNS.map((c) => fillColumn(c.key)),
    {
      key: 'linkedInvoices',
      header: 'Hóa đơn đã gắn',
      width: 26,
      locked: true,
      zone: 'view',
    },
    ...CASE_PNL_COLUMNS.filter(
      (c) => c.key !== 'stt' && c.key !== 'caseCode',
    ).map(pnlColumn),
  ];

/** Cột "Chi tiết trong kỳ" của dòng PDV (giá trị lấy từ PnL của PDV). */
export const RECONCILIATION_GARAGE_PNL_KEYS: ReadonlySet<string> = new Set(
  CASE_PNL_COLUMNS.filter((c) => c.key !== 'stt' && c.key !== 'caseCode').map(
    (c) => c.key,
  ),
);

/** Màu phân vùng: tiêu đề và dải nhãn vùng điền (hổ phách), dải nhãn vùng xem (xám). */
export const RECONCILIATION_GARAGE_ZONE_COLORS = {
  fillHeader: 'FFB45309',
  fillBand: 'FFD97706',
  fillSummary: 'FFFEF3C7',
  viewBand: 'FF64748B',
  viewText: 'FF475569',
  divider: 'FF0F172A',
} as const;

/** Cột kế toán điền (so sánh với phiếu có sẵn, đọc thành phiếu mới). */
export const RECONCILIATION_GARAGE_EDITABLE_KEYS =
  RECONCILIATION_GARAGE_COLUMNS.filter((c) => !c.locked).map((c) => c.key);

/** Cột khóa của dòng phiếu: dòng có khóa mà sửa các ô này thì bị từ chối. */
export const RECONCILIATION_GARAGE_CASE_LOCKED_KEYS = [
  'caseCode',
  'voucherCode',
] as const satisfies readonly ReconciliationGarageColumnKey[];

/** Chữ cột trên sheet Đối chiếu (A, B, ..., AA). */
export function reconciliationGarageColumnLetter(key: string): string {
  const n =
    RECONCILIATION_GARAGE_SHEET_COLUMNS.findIndex((c) => c.key === key) + 1;
  if (n < 1) throw new Error(`Cột đối chiếu không tồn tại: ${key}`);
  return getExcelColumnLetter(n);
}

/** Dòng PDV (khóa dòng `CASE:`), không phải dòng phiếu. */
export const isReconciliationGarageCaseRowKey = (value: unknown): boolean =>
  typeof value === 'string' &&
  value.trim().toUpperCase().startsWith(RECONCILIATION_GARAGE_CASE_ROW_PREFIX);
