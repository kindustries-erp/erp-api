/**
 * Kiểu dữ liệu và parser dùng chung cho bảng server-side (V1 và V2 `V2StandardTable`).
 * Hàm thuần, không gọi DB.
 */

export type TableColumnType = 'text' | 'status' | 'number' | 'date';

/** `sql` là biểu thức SQL đã đủ alias (ví dụ `bp.code`), không nhận input từ client. */
export interface TableColumnDef {
  sql: string;
  type: TableColumnType;
}

/** Key là tên cột phía client (camelCase và snake_case đều được khai báo). */
export type TableColumnMap = Record<string, TableColumnDef>;

export const TABLE_BLANK_VALUE = '__BLANK__';
export const TABLE_ALL_MATCHING_VALUE = '__ALL_MATCHING__';

export interface TableOperatorFilter {
  operator: string;
  value?: string;
  valueTo?: string;
}

export interface TableDateRange {
  from?: string;
  to?: string;
}

export interface TableFilterPayload {
  columnFilters?: Record<string, string[]>;
  columnSearch?: Record<string, string>;
  columnOperators?: Record<string, TableOperatorFilter>;
  dateRanges?: Record<string, TableDateRange>;
}

const OPERATORS_BY_TYPE: Record<TableColumnType, ReadonlySet<string>> = {
  text: new Set([
    'contains',
    'not_contains',
    'starts_with',
    'ends_with',
    'equals',
    'not_equals',
    'is_empty',
    'is_not_empty',
  ]),
  status: new Set(['equals', 'not_equals', 'is_empty', 'is_not_empty']),
  number: new Set([
    'eq',
    'neq',
    'gt',
    'gte',
    'lt',
    'lte',
    'between',
    'is_empty',
    'is_not_empty',
  ]),
  date: new Set([
    'eq',
    'before',
    'after',
    'between',
    'is_empty',
    'is_not_empty',
  ]),
};

/** Operator có áp dụng được cho kiểu cột không. Sai kiểu thì bị bỏ qua, không gây lỗi SQL. */
export const isOperatorAllowed = (
  type: TableColumnType,
  operator: string,
): boolean => OPERATORS_BY_TYPE[type].has(operator);

/** Tra cứu cột theo key; key không có trong whitelist trả về null. */
export const resolveTableColumn = (
  columns: TableColumnMap,
  key: string,
): TableColumnDef | null =>
  Object.prototype.hasOwnProperty.call(columns, key) ? columns[key] : null;

export const parseFilterRecord = <T>(raw: unknown): T | undefined => {
  if (!raw) return undefined;
  if (typeof raw === 'object') return raw as T;
  if (typeof raw !== 'string') return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : undefined;
  } catch {
    return undefined;
  }
};

const VN_OFFSET = '+07:00';

/**
 * Chuỗi `YYYY-MM-DD` thành mốc đầu/cuối ngày theo giờ Việt Nam.
 * Trả về null nếu sai định dạng hoặc không phải ngày hợp lệ.
 */
export const parseVietnamDate = (
  value: string | undefined,
  endOfDay = false,
): Date | null => {
  const normalized = value?.trim() ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return null;
  const time = endOfDay ? '23:59:59.999' : '00:00:00.000';
  const date = new Date(`${normalized}T${time}${VN_OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const isValidGroupedInt = (str: string, sep: '.' | ','): boolean => {
  const groups = str.split(sep);
  if (groups.length === 1) return /^\d+$/.test(groups[0]);
  return (
    /^\d{1,3}$/.test(groups[0]) &&
    groups.slice(1).every((group) => /^\d{3}$/.test(group))
  );
};

/**
 * Chuỗi số thành number hữu hạn, hỗ trợ số thường, chia hàng ngàn (`.` / `,`)
 * và phần thập phân (`.` / `,`); sai thì null.
 */
export const parseFiniteNumber = (
  value: string | number | null | undefined,
): number | null => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string') return null;

  const compact = value.trim().replace(/[\s\u00A0]+/g, '');
  if (compact === '') return null;

  const signMatch = compact.match(/^([+-]?)(.*)$/);
  const sign = signMatch?.[1] ?? '';
  const body = signMatch?.[2] ?? '';
  if (!body) return null;

  if (/^\d+$/.test(body)) {
    const num = Number(`${sign}${body}`);
    return Number.isFinite(num) ? num : null;
  }

  const hasDot = body.includes('.');
  const hasComma = body.includes(',');
  let canonical: string | null = null;

  if (hasDot && hasComma) {
    const lastDot = body.lastIndexOf('.');
    const lastComma = body.lastIndexOf(',');
    const decSep: '.' | ',' = lastDot > lastComma ? '.' : ',';
    const thouSep: '.' | ',' = decSep === '.' ? ',' : '.';
    const parts = body.split(decSep);
    if (parts.length === 2 && parts[1] && /^\d+$/.test(parts[1])) {
      if (isValidGroupedInt(parts[0], thouSep)) {
        const intPart = parts[0].split(thouSep).join('');
        canonical = `${intPart}.${parts[1]}`;
      }
    }
  } else if (hasDot || hasComma) {
    const sep: '.' | ',' = hasDot ? '.' : ',';
    const parts = body.split(sep);
    if (parts.length > 2) {
      if (isValidGroupedInt(body, sep)) {
        canonical = parts.join('');
      }
    } else if (parts.length === 2) {
      const [rawInt, fracPart] = parts;
      if (/^\d*$/.test(rawInt) && /^\d+$/.test(fracPart)) {
        const intPart = rawInt || '0';
        const isThousand3 =
          /^[1-9]\d{0,2}$/.test(intPart) && fracPart.length === 3;
        canonical = isThousand3
          ? `${intPart}${fracPart}`
          : `${intPart}.${fracPart}`;
      }
    }
  }

  if (canonical === null) return null;
  const num = Number(`${sign}${canonical}`);
  return Number.isFinite(num) ? num : null;
};

/**
 * Bộ lọc cột của danh sách (các JSON trong query) thành envelope cho applyTableFilters.
 * Dùng chung cho mọi list V2 dùng bộ lọc chuẩn, để service không lặp bốn lần parseFilterRecord.
 */
export const parseListFilterPayload = (query: {
  column_filters?: unknown;
  column_search?: unknown;
  column_operators?: unknown;
  date_ranges?: unknown;
}): TableFilterPayload => ({
  columnFilters: parseFilterRecord<Record<string, string[]>>(
    query.column_filters,
  ),
  columnSearch: parseFilterRecord<Record<string, string>>(query.column_search),
  columnOperators: parseFilterRecord<Record<string, TableOperatorFilter>>(
    query.column_operators,
  ),
  dateRanges: parseFilterRecord<Record<string, TableDateRange>>(
    query.date_ranges,
  ),
});

/** Bộ lọc gửi kèm `column-options`: envelope đầy đủ, hoặc dạng rút gọn `{ cột: [giá trị] }` của bảng V2. */
export const parseOptionsFilterPayload = (raw: unknown): TableFilterPayload => {
  const parsed = parseFilterRecord<
    TableFilterPayload & Record<string, unknown>
  >(raw);
  if (!parsed) return {};
  const hasEnvelope = [
    'columnFilters',
    'columnSearch',
    'columnOperators',
    'dateRanges',
  ].some((key) => key in parsed);
  return hasEnvelope
    ? parsed
    : { columnFilters: parsed as Record<string, string[]> };
};
