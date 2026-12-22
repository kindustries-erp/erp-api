import type * as ExcelJS from 'exceljs';

/** Sheet ẩn giữ mã lô EXPORT; file upload phải còn sheet này để biết file xuất từ lô nào. */
export const RECONCILIATION_META_SHEET = '_ma_lo';

/** Giới hạn chung của file đối chiếu. */
export const RECONCILIATION_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const RECONCILIATION_MAX_ROWS = 5000;

export const RECONCILIATION_XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Tiêu đề cột thêm vào file kết quả. */
export const RECONCILIATION_RESULT_HEADER = 'Kết quả';

/** Ghi mã lô vào sheet ẩn (`veryHidden`: người dùng không mở được trong Excel). */
export function writeBatchMeta(wb: ExcelJS.Workbook, batchId: string): void {
  wb
    .addWorksheet(RECONCILIATION_META_SHEET, { state: 'veryHidden' })
    .getCell('A1').value = batchId;
}

/** Mã lô trong file; rỗng khi file không có sheet meta. */
export function readBatchMeta(wb: ExcelJS.Workbook): string {
  const value = wb.getWorksheet(RECONCILIATION_META_SHEET)?.getCell('A1').value;
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Thêm cột "Kết quả" cuối sheet, ghi nhãn theo số dòng của file.
 * Dòng không lớn hơn dòng tiêu đề bị bỏ qua.
 */
export function appendResultColumn(
  ws: ExcelJS.Worksheet,
  headerRow: number,
  labels: ReadonlyMap<number, string>,
  header: string = RECONCILIATION_RESULT_HEADER,
): number {
  const column = ws.columnCount + 1;
  const cell = ws.getRow(headerRow).getCell(column);
  cell.value = header;
  cell.font = { bold: true };
  ws.getColumn(column).width = 40;
  for (const [rowNumber, label] of labels) {
    if (rowNumber > headerRow) {
      ws.getRow(rowNumber).getCell(column).value = label;
    }
  }
  return column;
}

/** `a.xlsx` → `a-ket-qua.xlsx`; không có tên thì `doi-chieu-ket-qua.xlsx`. */
export const reconciliationResultFileName = (fileName: string | null) =>
  `${(fileName ?? 'doi-chieu.xlsx').replace(/\.xlsx$/i, '')}-ket-qua.xlsx`;
