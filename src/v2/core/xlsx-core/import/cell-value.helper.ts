import { ImportErrorCode } from './xlsx-import.constants';
import { ImportColumnDef } from './xlsx-import.types';

export type ImportPrimitive = string | number | boolean | Date | null;

export type CoerceResult =
  | { ok: true; value: unknown }
  | { ok: false; code: ImportErrorCode; message: string };

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
/** Ngày 1970-01-01 tính theo serial của Excel (hệ 1900). */
const EXCEL_EPOCH_SERIAL = 25569;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Năm 2 chữ số: dưới 30 là 20xx, còn lại 19xx (quy ước của Excel). */
const TWO_DIGIT_YEAR_PIVOT = 30;

/** Rút giá trị nguyên thủy từ giá trị ô của exceljs (richText, formula, hyperlink, lỗi). */
export function normalizeCellValue(raw: unknown): ImportPrimitive {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const s = raw.trim();
    return s === '' ? null : s;
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      const text = (obj.richText as { text?: string }[])
        .map((t) => t.text ?? '')
        .join('');
      return normalizeCellValue(text);
    }
    if ('error' in obj) return null;
    if ('result' in obj) return normalizeCellValue(obj.result);
    if ('formula' in obj || 'sharedFormula' in obj) return null;
    if ('text' in obj) return normalizeCellValue(obj.text);
  }
  return null;
}

/**
 * Đọc số kiểu VN hoặc quốc tế: `1.234.567`, `1,234,567`, `1.234,5`, `1,234.5`, `(1.000)`.
 * Chuỗi chỉ có một dấu `.` hoặc `,` theo sau đúng 3 chữ số được hiểu là phân cách nghìn.
 */
export function parseImportNumber(value: ImportPrimitive): number | null {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  let s = value.replace(/\s|đ|vnđ|vnd/gi, '');
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalSep = lastDot > lastComma ? '.' : ',';
    const thousandSep = decimalSep === '.' ? ',' : '.';
    s = s.split(thousandSep).join('').replace(decimalSep, '.');
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const parts = s.split(sep);
    const isThousands =
      parts.length > 2 ||
      (parts[1].length === 3 && parts[0].length > 0 && parts[0] !== '0');
    s = isThousands ? parts.join('') : `${parts[0] || '0'}.${parts[1]}`;
    if (isThousands && parts.slice(1).some((p) => p.length !== 3)) return null;
  }
  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  return negative ? -num : num;
}

function buildVnDate(
  y: number,
  mo: number,
  d: number,
  h = 0,
  mi = 0,
  se = 0,
): Date | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) {
    return null;
  }
  const wallClock = Date.UTC(y, mo - 1, d, h, mi, se);
  const check = new Date(wallClock);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return new Date(wallClock - VN_OFFSET_MS);
}

/**
 * Đọc ngày giờ theo giờ Việt Nam (+07:00), cùng quy ước với `parseVNLocalDate` của sao kê.
 * Nhận Date của exceljs (giờ treo tường lưu dạng UTC), serial Excel (số hoặc chuỗi 5 chữ số),
 * `dd/MM/yyyy [HH:mm[:ss]]`, `dd-MM-yyyy`, `yyyy-MM-dd`, `dd/MM/yy` (00–29 → 20xx, 30–99 → 19xx
 * như Excel). Dấu phân cách lặp (`26//11/2025`) được chấp nhận.
 */
export function parseImportDate(value: ImportPrimitive): Date | null {
  if (value instanceof Date) return new Date(value.getTime() - VN_OFFSET_MS);
  if (typeof value === 'string' && /^\d{5}$/.test(value.trim())) {
    return parseImportDate(Number(value.trim()));
  }
  if (typeof value === 'number') {
    if (value <= 0 || value > 2958465) return null;
    const wallClock = Math.round((value - EXCEL_EPOCH_SERIAL) * DAY_MS);
    return new Date(wallClock - VN_OFFSET_MS);
  }
  if (typeof value !== 'string') return null;

  const m =
    /^(\d{1,4})[/.-]+(\d{1,2})[/.-]+(\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      value.trim(),
    );
  if (!m) return null;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const time = [
    Number(m[4] ?? 0),
    Number(m[5] ?? 0),
    Number(m[6] ?? 0),
  ] as const;
  if (m[1].length === 4) return buildVnDate(a, b, c, ...time);
  if (m[3].length === 4) return buildVnDate(c, b, a, ...time);
  if (m[3].length === 2) {
    const year = c < TWO_DIGIT_YEAR_PIVOT ? 2000 + c : 1900 + c;
    return buildVnDate(year, b, a, ...time);
  }
  return null;
}

const TRUE_VALUES = ['true', '1', 'x', 'co', 'yes', 'y', 'dung'];
const FALSE_VALUES = ['false', '0', 'khong', 'no', 'n', 'sai'];

export function stripVietnamese(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function parseImportBoolean(value: ImportPrimitive): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number')
    return value === 1 ? true : value === 0 ? false : null;
  if (typeof value !== 'string') return null;
  const s = stripVietnamese(value).trim().toLowerCase();
  if (TRUE_VALUES.includes(s)) return true;
  if (FALSE_VALUES.includes(s)) return false;
  return null;
}

function toText(value: ImportPrimitive): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function fail(code: ImportErrorCode, message: string): CoerceResult {
  return { ok: false, code, message };
}

function coerceTyped<T extends object>(
  def: ImportColumnDef<T>,
  value: Exclude<ImportPrimitive, null>,
): CoerceResult {
  switch (def.type) {
    case 'number': {
      const num = parseImportNumber(value as ImportPrimitive);
      if (num === null)
        return fail(ImportErrorCode.INVALID_NUMBER, 'không phải số hợp lệ');
      if (def.min !== undefined && num < def.min) {
        return fail(
          ImportErrorCode.OUT_OF_RANGE,
          `phải lớn hơn hoặc bằng ${def.min}`,
        );
      }
      if (def.max !== undefined && num > def.max) {
        return fail(
          ImportErrorCode.OUT_OF_RANGE,
          `phải nhỏ hơn hoặc bằng ${def.max}`,
        );
      }
      return { ok: true, value: num };
    }
    case 'date': {
      const date = parseImportDate(value);
      if (!date)
        return fail(
          ImportErrorCode.INVALID_DATE,
          'không phải ngày hợp lệ (dd/MM/yyyy)',
        );
      return { ok: true, value: date };
    }
    case 'boolean': {
      const bool = parseImportBoolean(value);
      if (bool === null)
        return fail(ImportErrorCode.INVALID_BOOLEAN, 'chỉ nhận Có/Không');
      return { ok: true, value: bool };
    }
    case 'enum': {
      const text = toText(value).trim().toLowerCase();
      const match = (def.enumValues ?? []).find(
        (v) => v.toLowerCase() === text,
      );
      if (match === undefined) {
        return fail(
          ImportErrorCode.INVALID_ENUM,
          `chỉ nhận một trong: ${(def.enumValues ?? []).join(', ')}`,
        );
      }
      return { ok: true, value: match };
    }
    default: {
      const text = toText(value).trim();
      if (def.maxLength !== undefined && text.length > def.maxLength) {
        return fail(ImportErrorCode.TOO_LONG, `dài quá ${def.maxLength} ký tự`);
      }
      return { ok: true, value: text };
    }
  }
}

/**
 * Ép giá trị thô của một ô theo khai báo cột: chuẩn hóa, kiểm bắt buộc, ép kiểu,
 * kiểm ràng buộc rồi áp `transform`. Ô trống không bắt buộc trả `value: null`.
 * `validate` của cột chạy ở `row-parser` vì cần cả dòng.
 */
export function coerceCell<T extends object>(
  def: ImportColumnDef<T>,
  raw: unknown,
): CoerceResult {
  const value = normalizeCellValue(raw);
  if (value === null) {
    return def.required
      ? fail(ImportErrorCode.REQUIRED, 'bắt buộc nhập')
      : { ok: true, value: null };
  }
  const typed = coerceTyped(def, value);
  if (!typed.ok || !def.transform) return typed;
  return { ok: true, value: def.transform(typed.value) };
}
