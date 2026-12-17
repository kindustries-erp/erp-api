import * as ExcelJS from 'exceljs';

import { normalizeCellValue, stripVietnamese } from './cell-value.helper';
import { XLSX_IMPORT_HEADER_SCAN_ROWS } from './xlsx-import.constants';
import { ImportColumnDef } from './xlsx-import.types';

export interface HeaderLocation<T extends object> {
  /** Dòng header (đánh số từ 1); 0 khi không dòng nào khớp. */
  headerRow: number;
  /** Chỉ số cột (đánh số từ 1) theo `key`; cột không tìm thấy thì vắng mặt. */
  colIndex: Partial<Record<keyof T & string, number>>;
  /** Cột bắt buộc không tìm thấy. */
  missingRequired: ImportColumnDef<T>[];
}

/**
 * Chuẩn hóa tên cột để so khớp: bỏ dấu, phần trong ngoặc (`(*)`, `(đã đối chiếu)`),
 * `*`, `:`, khoảng trắng thừa, không phân biệt hoa thường.
 */
export function normalizeHeaderText(text: string): string {
  return stripVietnamese(text)
    .toLowerCase()
    .replace(/\([^)]*\)|\*/g, ' ')
    .replace(/[:\n\r\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function rowHeaderTexts(row: ExcelJS.Row): Map<number, string> {
  const texts = new Map<number, string>();
  row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const value = normalizeCellValue(cell.value);
    if (value === null || value instanceof Date) return;
    const text = normalizeHeaderText(String(value));
    if (text) texts.set(colNumber, text);
  });
  return texts;
}

function matchColumns<T extends object>(
  texts: Map<number, string>,
  columns: ImportColumnDef<T>[],
): Partial<Record<keyof T & string, number>> {
  const result: Partial<Record<keyof T & string, number>> = {};
  const used = new Set<number>();
  for (const col of columns) {
    const names = [col.header, ...(col.aliases ?? [])].map(normalizeHeaderText);
    for (const [colNumber, text] of texts) {
      if (!used.has(colNumber) && names.includes(text)) {
        result[col.key] = colNumber;
        used.add(colNumber);
        break;
      }
    }
  }
  return result;
}

/**
 * Dò dòng header trong `scanRows` dòng đầu: chọn dòng khớp nhiều cột nhất
 * (theo `header` hoặc `aliases`). Hòa thì lấy dòng trên cùng.
 */
export function locateHeader<T extends object>(
  sheet: ExcelJS.Worksheet,
  columns: ImportColumnDef<T>[],
  options: { scanRows?: number } = {},
): HeaderLocation<T> {
  const scanRows = Math.min(
    options.scanRows ?? XLSX_IMPORT_HEADER_SCAN_ROWS,
    Math.max(sheet.rowCount, 0),
  );
  let best: {
    row: number;
    colIndex: Partial<Record<keyof T & string, number>>;
  } = {
    row: 0,
    colIndex: {},
  };
  let bestCount = 0;

  for (let r = 1; r <= scanRows; r++) {
    const colIndex = matchColumns(rowHeaderTexts(sheet.getRow(r)), columns);
    const count = Object.keys(colIndex).length;
    if (count > bestCount) {
      best = { row: r, colIndex };
      bestCount = count;
    }
  }

  return {
    headerRow: best.row,
    colIndex: best.colIndex,
    missingRequired: columns.filter((c) => c.required && !best.colIndex[c.key]),
  };
}
