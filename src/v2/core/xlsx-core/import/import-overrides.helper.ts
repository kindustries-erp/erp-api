import { XLSX_IMPORT_MAX_ROWS } from './xlsx-import.constants';
import { ImportOverrides, ImportSchema } from './xlsx-import.types';

/** Độ dài tối đa của một giá trị sửa trên giao diện. */
export const IMPORT_OVERRIDE_MAX_VALUE_LENGTH = 2000;

/** Lỗi bản vá không hợp lệ; thông điệp an toàn để trả cho client. */
export class ImportOverridesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportOverridesError';
  }
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function toRowNumber(raw: string | number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new ImportOverridesError(
      `Số dòng "${raw}" trong bản sửa không hợp lệ`,
    );
  }
  return n;
}

/**
 * Đọc và kiểm tra bản vá (JSON) người dùng gửi kèm file:
 * `{ cells: { "<dòng>": { "<key cột>": "<giá trị>" | null } }, skipRows: [<dòng>] }`.
 * Chỉ nhận key có trong schema, giá trị chuỗi hoặc null (tối đa 2000 ký tự),
 * tổng số dòng vá/bỏ qua không quá `maxRows`. Trống hoặc không gửi thì trả `undefined`.
 */
export function parseImportOverrides<T extends object>(
  json: string | undefined | null,
  schema: ImportSchema<T>,
): ImportOverrides | undefined {
  if (json === undefined || json === null || json.trim() === '')
    return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new ImportOverridesError(
      'Bản sửa (overrides) không phải JSON hợp lệ',
    );
  }
  if (!isPlainObject(parsed)) {
    throw new ImportOverridesError('Bản sửa (overrides) phải là object');
  }
  const maxRows = schema.maxRows ?? XLSX_IMPORT_MAX_ROWS;
  const keys = new Set<string>(schema.columns.map((c) => c.key));
  const result: ImportOverrides = {};

  if (parsed.skipRows !== undefined) {
    if (!Array.isArray(parsed.skipRows) || parsed.skipRows.length > maxRows) {
      throw new ImportOverridesError('Danh sách dòng bỏ qua không hợp lệ');
    }
    result.skipRows = [
      ...new Set(parsed.skipRows.map((r) => toRowNumber(r as number))),
    ];
  }

  if (parsed.cells !== undefined) {
    if (!isPlainObject(parsed.cells)) {
      throw new ImportOverridesError('Bản sửa ô (cells) phải là object');
    }
    const entries = Object.entries(parsed.cells);
    if (entries.length > maxRows) {
      throw new ImportOverridesError(`Bản sửa vượt quá ${maxRows} dòng`);
    }
    const cells: NonNullable<ImportOverrides['cells']> = {};
    for (const [rowKey, rowValues] of entries) {
      const rowNumber = toRowNumber(rowKey);
      if (!isPlainObject(rowValues)) {
        throw new ImportOverridesError(
          `Bản sửa dòng ${rowNumber} phải là object`,
        );
      }
      const row: Record<string, string | null> = {};
      for (const [key, value] of Object.entries(rowValues)) {
        if (!keys.has(key)) {
          throw new ImportOverridesError(
            `Cột "${key}" không có trong mẫu import`,
          );
        }
        if (value !== null && typeof value !== 'string') {
          throw new ImportOverridesError(
            `Giá trị sửa ở dòng ${rowNumber} phải là chuỗi`,
          );
        }
        if (
          typeof value === 'string' &&
          value.length > IMPORT_OVERRIDE_MAX_VALUE_LENGTH
        ) {
          throw new ImportOverridesError(
            `Giá trị sửa ở dòng ${rowNumber} quá dài`,
          );
        }
        row[key] = value;
      }
      cells[rowNumber] = row;
    }
    result.cells = cells;
  }
  return result;
}
