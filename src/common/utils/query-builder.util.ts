import { Brackets, WhereExpressionBuilder } from 'typeorm';

const COMBINING_MARKS = /[\u0300-\u036f]/g;
const VI_ACCENTED_LOWER =
  'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ_';
const VI_PLAIN_LOWER =
  'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd ';

/**
 * Chuẩn hóa từ khóa tìm kiếm: bỏ dấu tiếng Việt, chuyển thường, đổi chuỗi `_` thành khoảng trắng.
 */
export function normalizeSearchKeyword(text: string): string {
  return text
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Escape ký tự đặc biệt của SQL LIKE (`\` và `%`, `_`). */
export function escapeSqlLike(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Biểu thức SQL PostgreSQL chuẩn hóa cột văn bản đồng bộ với `normalizeSearchKeyword`:
 * chuyển thường, bỏ dấu tiếng Việt và gom chuỗi `_` / khoảng trắng về một khoảng trắng.
 */
export function normalizeSqlTextExpr(sqlField: string): string {
  return `regexp_replace(translate(LOWER(${sqlField}), '${VI_ACCENTED_LOWER}', '${VI_PLAIN_LOWER}'), '\\s+', ' ', 'g')`;
}

interface ParsedKeyword {
  isExact: boolean;
  raw: string;
  normalized: string;
}

function parseKeywords(searchString: string): ParsedKeyword[] {
  return searchString
    .split(';')
    .map((k) => k.trim())
    .filter((k) => k.length > 0)
    .map((kw) => {
      const isExact = kw.startsWith('"') && kw.endsWith('"') && kw.length >= 2;
      const raw = isExact ? kw.slice(1, -1) : kw;
      return {
        isExact,
        raw,
        normalized: isExact ? raw : normalizeSearchKeyword(raw),
      };
    })
    .filter((item) => item.isExact || item.normalized.length > 0);
}

/**
 * Parses a search string separated by semicolon into an array of non-empty keywords.
 * Builds an OR condition for the given sqlField (case-, accent-, and underscore-insensitive for partial matches).
 * Uses parameter bindings to prevent SQL injection.
 */
export function applyMultiKeywordFilter(
  qb: WhereExpressionBuilder,
  sqlField: string,
  searchString: string,
  paramPrefix: string,
): WhereExpressionBuilder {
  if (!searchString) return qb;

  const keywords = parseKeywords(searchString);
  if (keywords.length === 0) return qb;

  const normalizedField = normalizeSqlTextExpr(sqlField);

  return qb.andWhere(
    new Brackets((sqb) => {
      keywords.forEach((kw, index) => {
        const paramName = `${paramPrefix}_${index}`;
        const condition = kw.isExact
          ? `${sqlField} ILIKE :${paramName}`
          : `${normalizedField} LIKE :${paramName} ESCAPE '\\'`;
        const params = {
          [paramName]: kw.isExact
            ? kw.raw
            : `%${escapeSqlLike(kw.normalized)}%`,
        };

        if (index === 0) {
          sqb.where(condition, params);
        } else {
          sqb.orWhere(condition, params);
        }
      });
    }),
  );
}

/** Từ khóa đã tách: `isExact` khi người dùng đặt trong ngoặc kép, `raw` đã bỏ ngoặc. */
export type SearchKeyword = Pick<ParsedKeyword, 'raw' | 'isExact'>;

/**
 * Điều kiện nối thêm bằng OR cho từng từ khóa (vd. so số tiền). Tên tham số phải bắt đầu bằng
 * `paramPrefix`; trả `null` khi từ khóa không áp dụng.
 */
export type KeywordConditionBuilder = (
  keyword: SearchKeyword,
  paramPrefix: string,
) => { sql: string; params: Record<string, unknown> } | null;

/**
 * Applies multi-keyword filter when there are multiple fields to search for EACH keyword (e.g., OR between fields).
 */
export function applyMultiKeywordMultiFieldFilter(
  qb: WhereExpressionBuilder,
  sqlFields: string[],
  searchString: string,
  paramPrefix: string,
  extraCondition?: KeywordConditionBuilder,
): WhereExpressionBuilder {
  if (!searchString || sqlFields.length === 0) return qb;

  const keywords = parseKeywords(searchString);
  if (keywords.length === 0) return qb;

  const normalizedFields = sqlFields.map((field) =>
    normalizeSqlTextExpr(field),
  );

  return qb.andWhere(
    new Brackets((sqb) => {
      keywords.forEach((kw, index) => {
        const paramName = `${paramPrefix}_${index}`;
        const extra = extraCondition?.(kw, `${paramName}_x`);
        const params = {
          [paramName]: kw.isExact
            ? kw.raw
            : `%${escapeSqlLike(kw.normalized)}%`,
          ...extra?.params,
        };

        const fieldCondition = kw.isExact
          ? sqlFields
              .map((field) => `${field} ILIKE :${paramName}`)
              .join(' OR ')
          : normalizedFields
              .map((field) => `${field} LIKE :${paramName} ESCAPE '\\'`)
              .join(' OR ');
        const condition = extra
          ? `${fieldCondition} OR ${extra.sql}`
          : fieldCondition;

        if (index === 0) {
          sqb.where(`(${condition})`, params);
        } else {
          sqb.orWhere(`(${condition})`, params);
        }
      });
    }),
  );
}
