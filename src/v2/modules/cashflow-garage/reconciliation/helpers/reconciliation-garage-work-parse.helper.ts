import { BadRequestException } from '@nestjs/common';
import type * as ExcelJS from 'exceljs';

import { normalizeCellValue } from '@/v2/core/engines/xlsx';

import { RECONCILIATION_GARAGE_MAX_SOURCE_ROWS } from './reconciliation-garage-columns';
import {
  WORK_COLUMNS,
  WORK_SHEETS,
} from './reconciliation-garage-work-columns';

/** Các cột hệ thống đọc lại từ sheet Đối soát; cột công thức không đọc. */
export const WORK_READ_KEYS = [
  'caseCode',
  'category',
  'party',
  'amount',
  'voucherCode',
  'newDate',
  'newAmount',
  'newMethod',
  'statementCode',
  'invoiceCode',
  'note',
  'rowKey',
] as const;
export type WorkReadKey = (typeof WORK_READ_KEYS)[number];

export interface WorkParsedRow {
  rowNumber: number;
  cells: Partial<Record<WorkReadKey, string | number>>;
}

/** Số hàng đầu dò tìm tiêu đề, phòng khi người dùng chèn thêm hàng ở trên. */
const HEADER_SEARCH_ROWS = 8;

const squash = (value: string) => value.replace(/\s+/g, ' ').trim();

const HEADERS = new Map(
  WORK_COLUMNS.work
    .filter((c) => (WORK_READ_KEYS as readonly string[]).includes(c.key))
    .map((c) => [c.header, c.key as WorkReadKey]),
);

export function findWorkHeader(sheet: ExcelJS.Worksheet): {
  headerRow: number;
  columns: Map<number, WorkReadKey>;
} {
  let best = { headerRow: 0, columns: new Map<number, WorkReadKey>() };
  for (let r = 1; r <= HEADER_SEARCH_ROWS; r++) {
    const columns = new Map<number, WorkReadKey>();
    sheet.getRow(r).eachCell((cell, index) => {
      const header = normalizeCellValue(cell.value);
      const key =
        typeof header === 'string' ? HEADERS.get(squash(header)) : undefined;
      if (key) columns.set(index, key);
    });
    if (columns.size > best.columns.size) best = { headerRow: r, columns };
  }
  return best;
}

const pad = (n: number) => String(n).padStart(2, '0');
function read(cell: ExcelJS.Cell): string | number | undefined {
  const value = normalizeCellValue(cell.value);
  if (value === null || typeof value === 'boolean') return undefined;
  if (value instanceof Date) {
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  return typeof value === 'string' ? squash(value) || undefined : value;
}

/** Sheet Đối soát của file; `null` khi file tải từ bản cũ không có sheet này. */
export function readWorkSheet(wb: ExcelJS.Workbook): WorkParsedRow[] | null {
  const sheet = wb.getWorksheet(WORK_SHEETS.work);
  if (!sheet) return null;
  const { headerRow, columns } = findWorkHeader(sheet);
  const found = new Set(columns.values());
  const missing = [...HEADERS].filter(([, key]) => !found.has(key));
  if (missing.length) {
    throw new BadRequestException(
      `Sheet ${WORK_SHEETS.work} thiếu cột: ${missing.map(([h]) => h).join(', ')}`,
    );
  }
  const rows: WorkParsedRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return;
    const cells: WorkParsedRow['cells'] = {};
    columns.forEach((key, index) => {
      const value = read(row.getCell(index));
      if (value !== undefined) cells[key] = value;
    });
    if (Object.keys(cells).length) rows.push({ rowNumber, cells });
  });
  if (rows.length > RECONCILIATION_GARAGE_MAX_SOURCE_ROWS) {
    throw new BadRequestException(
      `Sheet ${WORK_SHEETS.work} vượt ${RECONCILIATION_GARAGE_MAX_SOURCE_ROWS} dòng`,
    );
  }
  return rows;
}
