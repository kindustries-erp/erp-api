import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import { normalizeCellValue } from '@/v2/core/engines/xlsx';

import {
  RECONCILIATION_GARAGE_COLUMNS,
  RECONCILIATION_GARAGE_EDITABLE_KEYS,
  RECONCILIATION_GARAGE_MAX_ROWS,
  RECONCILIATION_GARAGE_META_SHEET,
  RECONCILIATION_GARAGE_SHEET,
  RECONCILIATION_GARAGE_SPARE_ROWS,
  type ReconciliationGarageColumnKey,
} from './reconciliation-garage-columns';
import {
  readReconciliationGarageInvoiceSheet,
  type ReconciliationGarageInvoiceParsedRow,
} from './reconciliation-garage-invoice-sheet.helper';
import {
  RECONCILIATION_GARAGE_EXAMPLE_KEY,
  reconciliationGarageHeaderText,
} from './reconciliation-garage-guide';

import { WORK_SHEETS } from './reconciliation-garage-work-columns';
import {
  readWorkSheet,
  type WorkParsedRow,
} from './reconciliation-garage-work-parse.helper';

export interface ReconciliationGarageParsedRow {
  rowNumber: number;
  cells: Partial<Record<ReconciliationGarageColumnKey, string | number>>;
}

export interface ReconciliationGarageParsedFile {
  batchId: string;
  rows: ReconciliationGarageParsedRow[];
  /** Sheet Hóa đơn; `null` khi file không có sheet này (file cũ). */
  invoiceRows: ReconciliationGarageInvoiceParsedRow[] | null;
  /** Sheet Đối soát; có thì hai sheet cũ chỉ để tham khảo, không đọc. `null` khi file tải từ bản cũ. */
  workRows: WorkParsedRow[] | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

function readCell(cell: ExcelJS.Cell): string | number | null {
  const value = normalizeCellValue(cell.value);
  if (value === null) return null;
  if (value instanceof Date) {
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  if (typeof value === 'boolean') return String(value);
  return typeof value === 'string' && !value.trim() ? null : value;
}

/** Dòng có ý nghĩa: có ô điền, hoặc là dòng phiếu tải từ hệ thống (để biết phiếu bị xóa khỏi file). */
const hasContent = (cells: ReconciliationGarageParsedRow['cells']) =>
  cells.voucherCode !== undefined ||
  RECONCILIATION_GARAGE_EDITABLE_KEYS.some((k) => cells[k] !== undefined);

/** Dòng ví dụ (Khóa dòng = VD): luôn bỏ qua, kể cả khi người dùng sửa ô khác. */
const isExampleRow = (cells: ReconciliationGarageParsedRow['cells']) =>
  String(cells.rowKey ?? '')
    .trim()
    .toUpperCase() === RECONCILIATION_GARAGE_EXAMPLE_KEY;

/** Số dòng đầu được dò tìm tiêu đề: file mới tiêu đề ở dòng 4 (dưới dòng tổng và nhãn vùng), file cũ ở dòng 1. */
const HEADER_SEARCH_ROWS = 6;

function headerColumns(
  row: ExcelJS.Row,
): Map<number, ReconciliationGarageColumnKey> {
  const columns = new Map<number, ReconciliationGarageColumnKey>();
  row.eachCell((cell, index) => {
    const header = reconciliationGarageHeaderText(
      String(normalizeCellValue(cell.value) ?? ''),
    );
    const column = RECONCILIATION_GARAGE_COLUMNS.find(
      (c) => c.header === header,
    );
    if (column) columns.set(index, column.key);
  });
  return columns;
}

/** Dòng tiêu đề là dòng đầu tiên khớp nhiều cột nhập nhất trong vài dòng đầu. */
export function findReconciliationGarageHeader(sheet: ExcelJS.Worksheet): {
  headerRow: number;
  columns: Map<number, ReconciliationGarageColumnKey>;
} {
  let best = { headerRow: 1, columns: headerColumns(sheet.getRow(1)) };
  for (let r = 2; r <= HEADER_SEARCH_ROWS; r++) {
    const columns = headerColumns(sheet.getRow(r));
    if (new Set(columns.values()).size > new Set(best.columns.values()).size) {
      best = { headerRow: r, columns };
    }
  }
  return best;
}

/**
 * Đọc file đối chiếu PDV: mã lô ở sheet ẩn, cột nhập nhận theo tiêu đề (đổi thứ tự, có hay không `(*)` đều được),
 * bỏ dòng ví dụ. Dòng tiêu đề tìm trong vài dòng đầu (file mới ở dòng 4, file cũ ở dòng 1); dòng tổng và nhãn
 * vùng phía trên không đọc. Cột "Chi tiết trong kỳ" không đọc; dòng PDV (`CASE:`) không có ô điền nên tự bị bỏ,
 * có ô điền thì `readReconciliationGarageRows` báo lỗi. File bố cục cũ vẫn đọc được.
 */
export async function parseReconciliationGarageFile(
  buffer: Buffer,
): Promise<ReconciliationGarageParsedFile> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new BadRequestException('Không đọc được file Excel (.xlsx)');
  }
  const sheet =
    wb.getWorksheet(RECONCILIATION_GARAGE_SHEET) ??
    wb.getWorksheet(WORK_SHEETS.work);
  const meta = wb
    .getWorksheet(RECONCILIATION_GARAGE_META_SHEET)
    ?.getCell('A1').value;
  const batchId = typeof meta === 'string' ? meta.trim() : '';
  if (!sheet || !batchId) {
    throw new BadRequestException(
      'Đây không phải file đối chiếu PDV tải từ hệ thống',
    );
  }
  const workRows = readWorkSheet(wb);
  if (workRows) return { batchId, rows: [], invoiceRows: null, workRows };
  const { headerRow, columns } = findReconciliationGarageHeader(sheet);
  const found = new Set(columns.values());
  const missing = RECONCILIATION_GARAGE_COLUMNS.filter(
    (c) => !found.has(c.key),
  );
  if (missing.length) {
    throw new BadRequestException(
      `File thiếu cột: ${missing.map((c) => c.header).join(', ')}`,
    );
  }
  const rows: ReconciliationGarageParsedRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return;
    const cells: ReconciliationGarageParsedRow['cells'] = {};
    columns.forEach((key, index) => {
      const value = readCell(row.getCell(index));
      if (value !== null) cells[key] = value;
    });
    if (isExampleRow(cells)) return;
    if (hasContent(cells)) rows.push({ rowNumber, cells });
  });
  const invoiceRows = readReconciliationGarageInvoiceSheet(wb);
  const total = rows.length + (invoiceRows?.length ?? 0);
  if (
    total >
    RECONCILIATION_GARAGE_MAX_ROWS + RECONCILIATION_GARAGE_SPARE_ROWS
  ) {
    throw new BadRequestException(
      `File vượt ${RECONCILIATION_GARAGE_MAX_ROWS} dòng`,
    );
  }
  return { batchId, rows, invoiceRows, workRows: null };
}
