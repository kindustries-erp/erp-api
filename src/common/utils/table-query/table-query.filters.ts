import { Brackets, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import {
  applyMultiKeywordFilter,
  escapeSqlLike,
  normalizeSearchKeyword,
  normalizeSqlTextExpr,
} from '../query-builder.util';
import {
  isOperatorAllowed,
  parseFiniteNumber,
  parseVietnamDate,
  resolveTableColumn,
  TABLE_ALL_MATCHING_VALUE,
  TABLE_BLANK_VALUE,
  TableColumnDef,
  TableColumnMap,
  TableFilterPayload,
  TableOperatorFilter,
} from './table-query.parse';

const isBlankCondition = (def: TableColumnDef): string =>
  def.type === 'text' || def.type === 'status'
    ? `(${def.sql} IS NULL OR ${def.sql} = '')`
    : `${def.sql} IS NULL`;

const isNotBlankCondition = (def: TableColumnDef): string =>
  def.type === 'text' || def.type === 'status'
    ? `(${def.sql} IS NOT NULL AND ${def.sql} != '')`
    : `${def.sql} IS NOT NULL`;

/** Biểu thức so khớp giá trị chọn trong bộ lọc, đã đổi về đúng kiểu so sánh. */
const selectionExpression = (def: TableColumnDef): string => {
  if (def.type === 'date') return `TO_CHAR(${def.sql}, 'YYYY-MM-DD')`;
  return def.sql;
};

const CURRENCY_PREFIX_RE = /^(?:đ|₫|vnđ|vnd|\$)\s*/i;
const CURRENCY_SUFFIX_RE = /\s*(?:đ|₫|vnđ|vnd|\$)$/i;
const PARTIAL_THOUSAND_RE = /^-?(?:\d{1,3}(?:[.,]\d{3})+[.,]\d{0,2}|\d+[.,])$/;

export interface NumberSearchFilterOptions {
  /** Bỏ dấu `-` đầu khi cột chỉ lưu số dương (vd cột Tiền ra `chi` hiển thị `-1.500.000` ở UI). */
  unsignedAmount?: boolean;
}

export interface ParsedNumberSearchKeyword {
  isExact: boolean;
  cleaned: string;
  parsed: number | null;
  partialDigits: string | null;
}

const normalizeNumericKeyword = (
  raw: string,
  unsignedAmount = false,
): string => {
  let cleaned = raw
    .trim()
    .replace(CURRENCY_PREFIX_RE, '')
    .replace(CURRENCY_SUFFIX_RE, '')
    .replace(/[\s\u00A0]+/g, '')
    .replace(/^\+/, '');
  if (unsignedAmount && cleaned.startsWith('-')) {
    cleaned = cleaned.slice(1);
  }
  return cleaned;
};

/** Phân tích danh sách từ khóa số (tách `;`, hỗ trợ `"..."`, đơn vị tiền và chuỗi gõ dở nhóm ngàn). */
export const parseNumberSearchKeywords = (
  searchString: string,
  options?: NumberSearchFilterOptions,
): ParsedNumberSearchKeyword[] => {
  if (!searchString) return [];
  return searchString
    .split(';')
    .map((k) => k.trim())
    .filter(Boolean)
    .map((kw) => {
      const isExact = kw.startsWith('"') && kw.endsWith('"') && kw.length >= 2;
      const inner = isExact ? kw.slice(1, -1).trim() : kw;
      const cleaned = normalizeNumericKeyword(inner, options?.unsignedAmount);
      const parsed = cleaned ? parseFiniteNumber(cleaned) : null;
      const partialDigits =
        parsed === null &&
        !isExact &&
        cleaned &&
        PARTIAL_THOUSAND_RE.test(cleaned)
          ? (cleaned.startsWith('-') ? '-' : '') +
            cleaned.replace(/^-/, '').replace(/[.,]/g, '')
          : null;
      return {
        isExact,
        cleaned: cleaned || inner,
        parsed,
        partialDigits,
      };
    });
};

const buildSingleNumberClause = (
  sqlField: string,
  textField: string,
  kw: ParsedNumberSearchKeyword,
  paramPrefix: string,
  index: number,
): { condition: string; params: Record<string, unknown> } => {
  const numParam = `${paramPrefix}_num_${index}`;
  const likeParam = `${paramPrefix}_like_${index}`;

  if (kw.parsed !== null) {
    if (kw.isExact) {
      return {
        condition: `${sqlField} = :${numParam}`,
        params: { [numParam]: kw.parsed },
      };
    }
    return {
      condition: `(${sqlField} = :${numParam} OR ${textField} LIKE :${likeParam} ESCAPE '\\')`,
      params: {
        [numParam]: kw.parsed,
        [likeParam]: `%${escapeSqlLike(String(kw.parsed))}%`,
      },
    };
  }

  const patternSource = kw.partialDigits ?? kw.cleaned;
  return {
    condition: `${textField} LIKE :${likeParam} ESCAPE '\\'`,
    params: {
      [likeParam]: kw.isExact
        ? escapeSqlLike(patternSource)
        : `%${escapeSqlLike(patternSource)}%`,
    },
  };
};

/** Dựng mệnh đề SQL OR + params cho tìm kiếm cột số (dùng lại được cho `andWhere` và `andHaving`). */
export const buildNumberSearchCondition = (
  sqlField: string,
  searchString: string,
  paramPrefix: string,
  options?: NumberSearchFilterOptions,
): { clause: string; params: Record<string, unknown> } | null => {
  const keywords = parseNumberSearchKeywords(searchString, options);
  if (keywords.length === 0) return null;

  const textField = `CAST(${sqlField} AS TEXT)`;
  const conditions: string[] = [];
  const params: Record<string, unknown> = {};
  keywords.forEach((kw, index) => {
    const built = buildSingleNumberClause(
      sqlField,
      textField,
      kw,
      paramPrefix,
      index,
    );
    conditions.push(built.condition);
    Object.assign(params, built.params);
  });

  return {
    clause: `(${conditions.join(' OR ')})`,
    params,
  };
};

/**
 * Tìm kiếm cột kiểu `number` theo danh sách từ khóa phân tách bởi `;`:
 * hỗ trợ số thường, chia hàng ngàn `.` / `,`, thập phân `.` / `,`, đơn vị tiền và số đang gõ dở.
 */
export const applyNumberSearchFilter = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  sqlField: string,
  searchString: string,
  paramPrefix: string,
  options?: NumberSearchFilterOptions,
): void => {
  const keywords = parseNumberSearchKeywords(searchString, options);
  if (keywords.length === 0) return;

  const textField = `CAST(${sqlField} AS TEXT)`;
  qb.andWhere(
    new Brackets((sqb) => {
      keywords.forEach((kw, index) => {
        const { condition, params } = buildSingleNumberClause(
          sqlField,
          textField,
          kw,
          paramPrefix,
          index,
        );
        if (index === 0) sqb.where(condition, params);
        else sqb.orWhere(condition, params);
      });
    }),
  );
};

const applySearch = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  def: TableColumnDef,
  value: string,
  param: string,
) => {
  if (def.type === 'number') {
    applyNumberSearchFilter(qb, def.sql, value, param);
    return;
  }
  const field =
    def.type === 'text' || def.type === 'status'
      ? def.sql
      : `CAST(${def.sql} AS TEXT)`;
  applyMultiKeywordFilter(qb, field, value, param);
};

const applySelection = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  def: TableColumnDef,
  values: string[],
  param: string,
) => {
  if (values[0] === TABLE_ALL_MATCHING_VALUE) {
    const keyword = values[1]?.trim();
    if (keyword) applySearch(qb, def, keyword, param);
    return;
  }

  const hasBlank = values.includes(TABLE_BLANK_VALUE);
  const rawSelected = values.filter((v) => v !== TABLE_BLANK_VALUE);
  const selected =
    def.type === 'number'
      ? rawSelected
          .map((v) => parseFiniteNumber(v))
          .filter((v): v is number => v !== null)
      : rawSelected;
  const hasSelected = selected.length > 0;
  const expression = selectionExpression(def);

  if (hasBlank && hasSelected) {
    qb.andWhere(
      new Brackets((nested) =>
        nested
          .where(`${expression} IN (:...${param})`, { [param]: selected })
          .orWhere(isBlankCondition(def)),
      ),
    );
  } else if (hasBlank) {
    qb.andWhere(isBlankCondition(def));
  } else if (hasSelected) {
    qb.andWhere(`${expression} IN (:...${param})`, { [param]: selected });
  }
};

const applyTextOperator = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  def: TableColumnDef,
  filter: TableOperatorFilter,
  param: string,
) => {
  const normalized = normalizeSearchKeyword(filter.value ?? '');
  if (!normalized) return;

  const expr = normalizeSqlTextExpr(def.sql);
  const escaped = escapeSqlLike(normalized);

  switch (filter.operator) {
    case 'contains':
      qb.andWhere(`${expr} LIKE :${param} ESCAPE '\\'`, {
        [param]: `%${escaped}%`,
      });
      return;
    case 'not_contains':
      qb.andWhere(`${expr} NOT LIKE :${param} ESCAPE '\\'`, {
        [param]: `%${escaped}%`,
      });
      return;
    case 'starts_with':
      qb.andWhere(`${expr} LIKE :${param} ESCAPE '\\'`, {
        [param]: `${escaped}%`,
      });
      return;
    case 'ends_with':
      qb.andWhere(`${expr} LIKE :${param} ESCAPE '\\'`, {
        [param]: `%${escaped}`,
      });
      return;
    case 'equals':
      qb.andWhere(`${expr} = :${param}`, { [param]: normalized });
      return;
    case 'not_equals':
      qb.andWhere(`${expr} <> :${param}`, { [param]: normalized });
      return;
    default:
      return;
  }
};

const applyNumberOperator = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  def: TableColumnDef,
  filter: TableOperatorFilter,
  param: string,
) => {
  const value = parseFiniteNumber(filter.value);
  if (value === null) return;

  const comparisons: Record<string, string> = {
    eq: '=',
    neq: '<>',
    gt: '>',
    gte: '>=',
    lt: '<',
    lte: '<=',
  };
  const sign = comparisons[filter.operator];
  if (sign) {
    qb.andWhere(`${def.sql} ${sign} :${param}`, { [param]: value });
    return;
  }
  if (filter.operator === 'between') {
    const upper = parseFiniteNumber(filter.valueTo);
    if (upper === null) return;
    qb.andWhere(`${def.sql} BETWEEN :${param}_from AND :${param}_to`, {
      [`${param}_from`]: value,
      [`${param}_to`]: upper,
    });
  }
};

const applyDateOperator = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  def: TableColumnDef,
  filter: TableOperatorFilter,
  param: string,
) => {
  const start = parseVietnamDate(filter.value);
  const end = parseVietnamDate(filter.value, true);
  if (!start || !end) return;

  switch (filter.operator) {
    case 'eq':
      qb.andWhere(`${def.sql} BETWEEN :${param}_from AND :${param}_to`, {
        [`${param}_from`]: start,
        [`${param}_to`]: end,
      });
      return;
    case 'before':
      qb.andWhere(`${def.sql} < :${param}`, { [param]: start });
      return;
    case 'after':
      qb.andWhere(`${def.sql} > :${param}`, { [param]: end });
      return;
    case 'between': {
      const rangeEnd = parseVietnamDate(filter.valueTo, true);
      if (!rangeEnd) return;
      qb.andWhere(`${def.sql} BETWEEN :${param}_from AND :${param}_to`, {
        [`${param}_from`]: start,
        [`${param}_to`]: rangeEnd,
      });
      return;
    }
    default:
      return;
  }
};

const applyOperator = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  def: TableColumnDef,
  filter: TableOperatorFilter,
  param: string,
) => {
  if (!isOperatorAllowed(def.type, filter.operator)) return;
  if (filter.operator === 'is_empty') {
    qb.andWhere(isBlankCondition(def));
    return;
  }
  if (filter.operator === 'is_not_empty') {
    qb.andWhere(isNotBlankCondition(def));
    return;
  }
  if (def.type === 'number') applyNumberOperator(qb, def, filter, param);
  else if (def.type === 'date') applyDateOperator(qb, def, filter, param);
  else applyTextOperator(qb, def, filter, param);
};

/** Khoảng ngày `from..to` (theo giờ VN) cho một cột kiểu date. */
export const applyDateBounds = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  sql: string,
  from: string | undefined,
  to: string | undefined,
  param: string,
) => {
  const start = parseVietnamDate(from);
  const end = parseVietnamDate(to, true);
  if (start)
    qb.andWhere(`${sql} >= :${param}_from`, { [`${param}_from`]: start });
  if (end) qb.andWhere(`${sql} <= :${param}_to`, { [`${param}_to`]: end });
};

/**
 * Áp dụng toàn bộ bộ lọc cột (search, chọn giá trị, operator, khoảng ngày) lên query builder.
 * `exceptColumn` bỏ qua bộ lọc của chính cột đang lấy danh sách gợi ý (cascading options).
 */
export const applyTableFilters = <T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  payload: TableFilterPayload,
  columns: TableColumnMap,
  prefix: string,
  exceptColumn?: string,
): void => {
  const isSkipped = (key: string) => key === exceptColumn;

  Object.entries(payload.columnSearch ?? {}).forEach(([key, value], index) => {
    const def = resolveTableColumn(columns, key);
    if (!def || isSkipped(key) || !value?.trim()) return;
    applySearch(qb, def, value.trim(), `${prefix}_search_${index}`);
  });

  Object.entries(payload.columnFilters ?? {}).forEach(
    ([key, values], index) => {
      const def = resolveTableColumn(columns, key);
      if (!def || isSkipped(key) || !Array.isArray(values) || !values.length)
        return;
      applySelection(qb, def, values, `${prefix}_select_${index}`);
    },
  );

  Object.entries(payload.columnOperators ?? {}).forEach(
    ([key, filter], index) => {
      const def = resolveTableColumn(columns, key);
      if (!def || isSkipped(key) || !filter || typeof filter !== 'object')
        return;
      applyOperator(qb, def, filter, `${prefix}_operator_${index}`);
    },
  );

  Object.entries(payload.dateRanges ?? {}).forEach(([key, range], index) => {
    const def = resolveTableColumn(columns, key);
    if (!def || def.type !== 'date' || isSkipped(key) || !range) return;
    applyDateBounds(
      qb,
      def.sql,
      range.from,
      range.to,
      `${prefix}_range_${index}`,
    );
  });
};
