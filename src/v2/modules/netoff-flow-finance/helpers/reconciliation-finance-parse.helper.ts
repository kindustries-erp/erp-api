import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import { normalizeCellValue } from '@/v2/core/engines/xlsx';

import {
  RECON_COLUMNS,
  RECON_MAX_ROWS,
  RECON_META_SHEET,
  RECON_SHEET,
  RECON_SPARE_ROWS,
  type ReconColumnKey,
} from './reconciliation-finance-columns';

export interface ReconParsedRow {
  rowNumber: number;
  cells: Partial<Record<ReconColumnKey, string | number>>;
}

export interface ReconParsedFile {
  batchId: string;
  rows: ReconParsedRow[];
}

const pad = (n: number) => String(n).padStart(2, '0');

function readCell(cell: ExcelJS.Cell): string | number | null {
  const value = normalizeCellValue(cell.value);
  if (value === null) return null;
  if (value instanceof Date) {
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  return typeof value === 'boolean' ? String(value) : value;
}

/** Đọc file đối chiếu: mã lô ở sheet ẩn, cột nhận theo tiêu đề (đổi thứ tự vẫn được). */
export async function parseReconciliationFile(
  buffer: Buffer,
): Promise<ReconParsedFile> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new BadRequestException('Không đọc được file Excel (.xlsx)');
  }
  const sheet = wb.getWorksheet(RECON_SHEET);
  const meta = wb.getWorksheet(RECON_META_SHEET)?.getCell('A1').value;
  const batchId = typeof meta === 'string' ? meta.trim() : '';
  if (!sheet || !batchId) {
    throw new BadRequestException(
      'Đây không phải file đối chiếu tải từ hệ thống',
    );
  }
  const columns = new Map<number, ReconColumnKey>();
  sheet.getRow(1).eachCell((cell, index) => {
    const header = String(normalizeCellValue(cell.value) ?? '');
    const column = RECON_COLUMNS.find((c) => c.header === header);
    if (column) columns.set(index, column.key);
  });
  const missing = RECON_COLUMNS.filter(
    (c) => ![...columns.values()].includes(c.key),
  );
  if (missing.length) {
    throw new BadRequestException(
      `File thiếu cột: ${missing.map((c) => c.header).join(', ')}`,
    );
  }
  const rows: ReconParsedRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cells: ReconParsedRow['cells'] = {};
    columns.forEach((key, index) => {
      const value = readCell(row.getCell(index));
      if (value !== null) cells[key] = value;
    });
    if (cells.code !== undefined || cells.invoice !== undefined) {
      rows.push({ rowNumber, cells });
    }
  });
  if (rows.length > RECON_MAX_ROWS + RECON_SPARE_ROWS) {
    throw new BadRequestException(`File vượt ${RECON_MAX_ROWS} dòng`);
  }
  return { batchId, rows };
}
