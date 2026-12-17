import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import { normalizeCellValue } from '@/v2/core/xlsx-core';

import {
  GARAGE_RECON_COLUMNS,
  GARAGE_RECON_EDITABLE_KEYS,
  GARAGE_RECON_MAX_ROWS,
  GARAGE_RECON_META_SHEET,
  GARAGE_RECON_SHEET,
  GARAGE_RECON_SPARE_ROWS,
  type GarageReconColumnKey,
} from './garage-recon-columns';
import {
  readGarageReconInvoiceSheet,
  type GarageReconInvoiceParsedRow,
} from './garage-recon-invoice-sheet.helper';
import {
  GARAGE_RECON_EXAMPLE_KEY,
  garageReconHeaderText,
} from './garage-recon-guide';

export interface GarageReconParsedRow {
  rowNumber: number;
  cells: Partial<Record<GarageReconColumnKey, string | number>>;
}

export interface GarageReconParsedFile {
  batchId: string;
  rows: GarageReconParsedRow[];
  /** Sheet Hóa đơn; `null` khi file không có sheet này (file cũ). */
  invoiceRows: GarageReconInvoiceParsedRow[] | null;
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
const hasContent = (cells: GarageReconParsedRow['cells']) =>
  cells.voucherCode !== undefined ||
  GARAGE_RECON_EDITABLE_KEYS.some((k) => cells[k] !== undefined);

/** Dòng ví dụ (Khóa dòng = VD): luôn bỏ qua, kể cả khi người dùng sửa ô khác. */
const isExampleRow = (cells: GarageReconParsedRow['cells']) =>
  String(cells.rowKey ?? '')
    .trim()
    .toUpperCase() === GARAGE_RECON_EXAMPLE_KEY;

/**
 * Đọc file đối chiếu PDV: mã lô ở sheet ẩn, cột nhập nhận theo tiêu đề (đổi thứ tự, có hay không `(*)` đều được),
 * bỏ dòng ví dụ. Cột "Chi tiết trong kỳ" không đọc; dòng PDV (`CASE:`) không có ô điền nên tự bị bỏ, có ô điền
 * thì `readGarageReconRows` báo lỗi. File bố cục cũ (cột PDV lặp trên từng dòng) vẫn đọc được.
 */
export async function parseGarageReconFile(
  buffer: Buffer,
): Promise<GarageReconParsedFile> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new BadRequestException('Không đọc được file Excel (.xlsx)');
  }
  const sheet = wb.getWorksheet(GARAGE_RECON_SHEET);
  const meta = wb.getWorksheet(GARAGE_RECON_META_SHEET)?.getCell('A1').value;
  const batchId = typeof meta === 'string' ? meta.trim() : '';
  if (!sheet || !batchId) {
    throw new BadRequestException(
      'Đây không phải file đối chiếu PDV tải từ hệ thống',
    );
  }
  const columns = new Map<number, GarageReconColumnKey>();
  sheet.getRow(1).eachCell((cell, index) => {
    const header = garageReconHeaderText(
      String(normalizeCellValue(cell.value) ?? ''),
    );
    const column = GARAGE_RECON_COLUMNS.find((c) => c.header === header);
    if (column) columns.set(index, column.key);
  });
  const found = new Set(columns.values());
  const missing = GARAGE_RECON_COLUMNS.filter((c) => !found.has(c.key));
  if (missing.length) {
    throw new BadRequestException(
      `File thiếu cột: ${missing.map((c) => c.header).join(', ')}`,
    );
  }
  const rows: GarageReconParsedRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cells: GarageReconParsedRow['cells'] = {};
    columns.forEach((key, index) => {
      const value = readCell(row.getCell(index));
      if (value !== null) cells[key] = value;
    });
    if (isExampleRow(cells)) return;
    if (hasContent(cells)) rows.push({ rowNumber, cells });
  });
  const invoiceRows = readGarageReconInvoiceSheet(wb);
  const total = rows.length + (invoiceRows?.length ?? 0);
  if (total > GARAGE_RECON_MAX_ROWS + GARAGE_RECON_SPARE_ROWS) {
    throw new BadRequestException(`File vượt ${GARAGE_RECON_MAX_ROWS} dòng`);
  }
  return { batchId, rows, invoiceRows };
}
