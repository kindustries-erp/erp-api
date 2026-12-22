import * as ExcelJS from 'exceljs';

import { coerceCell, normalizeCellValue } from './cell-value.helper';
import { locateHeader } from './header-locator.helper';
import { ImportErrorCode, XLSX_IMPORT_MAX_ROWS } from './xlsx-import.constants';
import {
  ImportColumnDef,
  ImportIssueSeverity,
  ImportOverrides,
  ImportParseResult,
  ImportParsedRow,
  ImportRowError,
  ImportSchema,
} from './xlsx-import.types';

function rawRowValues(row: ExcelJS.Row): unknown[] {
  const values: unknown[] = [];
  row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    values[colNumber] = normalizeCellValue(cell.value);
  });
  return values;
}

function cellIssue<T extends object>(
  rowNumber: number,
  def: ImportColumnDef<T>,
  code: ImportErrorCode,
  message: string,
  severity: ImportIssueSeverity,
): ImportRowError {
  return {
    row: rowNumber,
    column: def.header,
    key: def.key,
    code,
    message: `Dòng ${rowNumber}, cột "${def.header}": ${message}`,
    severity,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Text của ô như người dùng thấy trong file: ngày của exceljs (giờ treo tường lưu dạng UTC)
 * thành `dd/MM/yyyy[ HH:mm]`, còn lại giữ nguyên chuỗi.
 */
export function cellDisplayText(value: unknown): string {
  const v = normalizeCellValue(value);
  if (v === null) return '';
  if (v instanceof Date) {
    const date = `${pad(v.getUTCDate())}/${pad(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`;
    const hasTime = v.getUTCHours() || v.getUTCMinutes();
    return hasTime
      ? `${date} ${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`
      : date;
  }
  return String(v);
}

interface ParsedRowState<T extends object> {
  data: Partial<T>;
  errors: ImportRowError[];
  warnings: ImportRowError[];
  invalid: Partial<Record<keyof T & string, string>>;
}

/** Ghi nhận ô sai: cột `warn` thì để null + cảnh báo; còn lại là lỗi (ô trống bắt buộc luôn lỗi). */
function recordInvalid<T extends object>(
  state: ParsedRowState<T>,
  rowNumber: number,
  def: ImportColumnDef<T>,
  code: ImportErrorCode,
  message: string,
  original: unknown,
): void {
  if (def.onInvalid === 'warn' && code !== ImportErrorCode.REQUIRED) {
    (state.data as Record<string, unknown>)[def.key] = null;
    state.invalid[def.key] = cellDisplayText(original);
    state.warnings.push(cellIssue(rowNumber, def, code, message, 'warning'));
    return;
  }
  state.errors.push(cellIssue(rowNumber, def, code, message, 'error'));
}

function parseRow<T extends object>(
  rowNumber: number,
  columns: ImportColumnDef<T>[],
  originalOf: (def: ImportColumnDef<T>) => unknown,
): ParsedRowState<T> {
  const state: ParsedRowState<T> = {
    data: {},
    errors: [],
    warnings: [],
    invalid: {},
  };
  for (const def of columns) {
    const result = coerceCell(def, originalOf(def));
    if (result.ok) {
      (state.data as Record<string, unknown>)[def.key] = result.value;
    } else {
      recordInvalid(
        state,
        rowNumber,
        def,
        result.code,
        result.message,
        originalOf(def),
      );
    }
  }
  if (state.errors.length === 0) {
    for (const def of columns) {
      const value = (state.data as Record<string, unknown>)[def.key];
      if (value === null || value === undefined) continue;
      const message = def.validate?.(value, state.data) ?? null;
      if (message) {
        recordInvalid(
          state,
          rowNumber,
          def,
          ImportErrorCode.CUSTOM,
          message,
          originalOf(def),
        );
      }
    }
  }
  // Cảnh báo theo thứ tự cột khai báo (ép kiểu và validate chạy ở hai lượt khác nhau)
  const order = new Map(columns.map((c, i) => [c.header, i]));
  state.warnings.sort(
    (a, b) =>
      (order.get(a.column ?? '') ?? 0) - (order.get(b.column ?? '') ?? 0),
  );
  return state;
}

function uniqueKey<T extends object>(
  data: Partial<T>,
  fields: (keyof T & string)[],
): string | null {
  const parts = fields.map((f) => {
    const v = (data as Record<string, unknown>)[f];
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v as string | number | boolean).toLowerCase();
  });
  return parts.some((p) => p === null) ? null : JSON.stringify(parts);
}

function missingHeaderResult<T extends object>(
  columns: ImportColumnDef<T>[],
  headerRow: number,
  missingRequired: ImportColumnDef<T>[],
): ImportParseResult<T> {
  const missing = (
    headerRow === 0 ? columns.filter((c) => c.required) : missingRequired
  )
    .map((c) => `"${c.header}"`)
    .join(', ');
  return {
    rows: [],
    totalRows: 0,
    headerRow,
    warnings: [],
    rawByRow: {},
    skippedRows: [],
    errors: [
      {
        row: headerRow,
        code: ImportErrorCode.MISSING_HEADER,
        severity: 'error',
        message: `Không tìm thấy cột bắt buộc: ${missing || 'không khớp cột nào'}`,
      },
    ],
  };
}

/**
 * Đọc dữ liệu một sheet theo schema: dò header, ép kiểu từng ô, chạy `validate`,
 * kiểm trùng theo `uniqueBy`. Gom **mọi** lỗi, không dừng ở lỗi đầu.
 * Cột `onInvalid: 'warn'` sai thì vào `warnings` (dòng vẫn hợp lệ, ô = null).
 * Dòng trống (mọi cột đã khai báo đều trống) bị bỏ qua.
 * `overrides` (người dùng sửa trên giao diện): thay giá trị ô trước khi ép kiểu và bỏ qua dòng.
 */
export function parseImportRows<T extends object>(
  sheet: ExcelJS.Worksheet,
  schema: ImportSchema<T>,
  overrides: ImportOverrides = {},
): ImportParseResult<T> {
  const { columns } = schema;
  const loc = locateHeader(sheet, columns, { scanRows: schema.headerScanRows });
  if (loc.headerRow === 0 || loc.missingRequired.length > 0) {
    return missingHeaderResult(columns, loc.headerRow, loc.missingRequired);
  }

  const maxRows = schema.maxRows ?? XLSX_IMPORT_MAX_ROWS;
  const mappedIdx = Object.values(loc.colIndex) as number[];
  const skip = new Set(overrides.skipRows ?? []);
  const uniqueDef = columns.find((c) => c.key === schema.uniqueBy?.[0]);
  const rows: ImportParsedRow<T>[] = [];
  const errors: ImportRowError[] = [];
  const warnings: ImportRowError[] = [];
  const rawByRow: Record<number, Record<string, string>> = {};
  const skippedRows: number[] = [];
  const seen = new Map<string, number>();
  let totalRows = 0;

  for (let r = loc.headerRow + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const raw = rawRowValues(row);
    if (schema.stopWhen?.(raw)) break;
    const patch = overrides.cells?.[r];
    if (
      !patch &&
      mappedIdx.every((i) => raw[i] === null || raw[i] === undefined)
    )
      continue;
    if (skip.has(r)) {
      skippedRows.push(r);
      continue;
    }

    totalRows++;
    if (totalRows > maxRows) {
      errors.push({
        row: r,
        code: ImportErrorCode.TOO_MANY_ROWS,
        severity: 'error',
        message: `File vượt quá ${maxRows} dòng dữ liệu`,
      });
      break;
    }

    const originalOf = (def: ImportColumnDef<T>): unknown => {
      if (patch && def.key in patch) return patch[def.key];
      const idx = loc.colIndex[def.key];
      return idx ? row.getCell(idx).value : null;
    };
    rawByRow[r] = Object.fromEntries(
      columns.map((def) => [def.key, cellDisplayText(originalOf(def))]),
    );

    const parsed = parseRow(r, columns, originalOf);
    if (parsed.errors.length === 0 && schema.uniqueBy?.length) {
      const key = uniqueKey(parsed.data, schema.uniqueBy);
      const firstRow = key ? seen.get(key) : undefined;
      if (firstRow !== undefined) {
        parsed.errors.push({
          row: r,
          column: uniqueDef?.header,
          key: uniqueDef?.key,
          code: ImportErrorCode.DUPLICATE,
          severity: 'error',
          message: `Dòng ${r} trùng với dòng ${firstRow}`,
        });
      } else if (key) {
        seen.set(key, r);
      }
    }

    warnings.push(...parsed.warnings);
    if (parsed.errors.length > 0) {
      errors.push(...parsed.errors);
    } else {
      const parsedRow: ImportParsedRow<T> = {
        rowNumber: r,
        data: parsed.data as T,
      };
      if (Object.keys(parsed.invalid).length)
        parsedRow.invalid = parsed.invalid;
      rows.push(parsedRow);
    }
  }

  if (totalRows === 0) {
    errors.push({
      row: 0,
      code: ImportErrorCode.NO_DATA,
      severity: 'error',
      message: 'File không có dòng dữ liệu nào',
    });
  }

  return {
    rows,
    errors,
    warnings,
    totalRows: Math.min(totalRows, maxRows),
    headerRow: loc.headerRow,
    rawByRow,
    skippedRows,
  };
}
