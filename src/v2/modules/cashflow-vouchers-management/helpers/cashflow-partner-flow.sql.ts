import {
  CASHFLOW_OVERVIEW_SCOPE,
  EXTERNAL_FLOW_SQL,
} from './cashflow-overview.sql';

/** Khóa của dòng gom các giao dịch không có tên đối tượng. */
export const BLANK_PARTNER_KEY = 'blank';

const RAW_NAME = `COALESCE(NULLIF(btrim(v.partner_name), ''), NULLIF(btrim(v.correspondent_name), ''))`;

/**
 * Khóa gom đối tượng: đã gắn danh mục thì theo đối tác, chưa gắn thì theo tên trên sao kê
 * (không phân biệt hoa thường, khoảng trắng). Không theo số tài khoản vì một người có thể dùng nhiều số.
 */
export const PARTNER_FLOW_KEY_SQL = `CASE
  WHEN v.partner_id IS NOT NULL THEN concat('id_', v.partner_id)
  WHEN ${RAW_NAME} IS NOT NULL THEN concat('name_', lower(regexp_replace(${RAW_NAME}, '[[:space:]]+', ' ', 'g')))
  ELSE '${BLANK_PARTNER_KEY}' END`;

/** Điều kiện cho danh sách giao dịch của một đối tượng: khớp đúng số liệu tab đối tượng. */
export const PARTNER_FLOW_LIST_SQL = `${PARTNER_FLOW_KEY_SQL} = :cfmPartnerKey
  AND ${EXTERNAL_FLOW_SQL}
  AND (EXISTS (SELECT 1 FROM finance_bank_accounts pba WHERE pba.id = v.bank_account_id AND pba.is_deleted = false)
    OR EXISTS (SELECT 1 FROM finance_cash_books pcb WHERE pcb.id = v.cash_book_id AND pcb.is_deleted = false))`;

const NAME = `COALESCE(
  (SELECT NULLIF(bp.name, '') FROM business_partners_management bp WHERE bp.id = g."partnerId"), g."rawName")`;

const GROUPED = `
  WITH g AS (
    SELECT ${PARTNER_FLOW_KEY_SQL} AS "partnerKey",
      (array_agg(v.partner_id))[1] AS "partnerId",
      (array_agg(${RAW_NAME} ORDER BY v.trans_date DESC, v.id) FILTER (WHERE ${RAW_NAME} IS NOT NULL))[1] AS "rawName",
      SUM(v.credit_amount)::float8 AS "cashIn",
      SUM(v.debit_amount)::float8 AS "cashOut",
      COUNT(*)::int AS "count",
      to_char(MAX(v.trans_date), 'YYYY-MM-DD') AS "lastDate"
    ${CASHFLOW_OVERVIEW_SCOPE} AND ${EXTERNAL_FLOW_SQL}
    GROUP BY 1
  ), p AS (
    SELECT g."partnerKey", g."partnerId", ${NAME} AS name,
      g."cashIn", g."cashOut", g."cashIn" - g."cashOut" AS net, g."count", g."lastDate"
    FROM g
  )`;

export const PARTNER_FLOW_SORTS = {
  name: 'p.name',
  cashIn: 'p."cashIn"',
  cashOut: 'p."cashOut"',
  net: 'p.net',
  count: 'p."count"',
  lastDate: 'p."lastDate"',
} as const;

export type PartnerFlowSort = keyof typeof PARTNER_FLOW_SORTS;

/** `$5` từ khóa tên (null: không lọc), `$6` lọc IN / OUT / UNLINKED (null: tất cả). */
const FILTER = `
  WHERE ($5::text IS NULL OR p.name ILIKE '%' || $5::text || '%')
    AND ($6::text IS NULL
      OR ($6::text = 'IN' AND p."cashIn" > 0)
      OR ($6::text = 'OUT' AND p."cashOut" > 0)
      OR ($6::text = 'UNLINKED' AND p."partnerId" IS NULL))`;

/** Trang danh sách; dòng không có tên luôn đứng cuối khi không chọn cột sắp xếp. `$7` limit, `$8` offset. */
export function partnerFlowPageSql(
  sort?: PartnerFlowSort,
  direction: 'ASC' | 'DESC' = 'DESC',
): string {
  const order = sort
    ? `${PARTNER_FLOW_SORTS[sort]} ${direction} NULLS LAST`
    : `(p."partnerKey" = '${BLANK_PARTNER_KEY}'), p."cashIn" + p."cashOut" DESC`;
  return `${GROUPED}
  SELECT p.*, COUNT(*) OVER ()::int AS "totalRows"
  FROM p ${FILTER}
  ORDER BY ${order}, p."partnerKey" LIMIT $7::int OFFSET $8::int`;
}

/** Tổng của tab, không theo từ khóa và bộ lọc để luôn khớp tab Tổng quan. */
export const PARTNER_FLOW_SUMMARY_SQL = `${GROUPED}
  SELECT COUNT(*) FILTER (WHERE p."partnerKey" <> '${BLANK_PARTNER_KEY}')::int AS partners,
    COALESCE(SUM(p."cashIn"), 0)::float8 AS "cashIn",
    COALESCE(SUM(p."cashOut"), 0)::float8 AS "cashOut",
    COALESCE(SUM(p."cashIn" + p."cashOut") FILTER (WHERE p."partnerId" IS NULL), 0)::float8 AS unlinked
  FROM p`;

/** Thu chi theo tháng của các đối tượng trong trang. `$5` danh sách khóa. */
export const PARTNER_FLOW_MONTHS_SQL = `
  SELECT ${PARTNER_FLOW_KEY_SQL} AS "partnerKey", to_char(v.trans_date, 'YYYY-MM') AS month,
    SUM(v.credit_amount)::float8 AS "cashIn", SUM(v.debit_amount)::float8 AS "cashOut"
  ${CASHFLOW_OVERVIEW_SCOPE} AND ${EXTERNAL_FLOW_SQL}
    AND ${PARTNER_FLOW_KEY_SQL} = ANY($5::text[])
  GROUP BY 1, 2`;

/** Một đối tượng trong kỳ. `$5` khóa. */
export const PARTNER_FLOW_DETAIL_SQL = `${GROUPED}
  SELECT p.* FROM p WHERE p."partnerKey" = $5::text`;

/** Số tài khoản đối ứng của đối tượng trong kỳ. `$5` khóa. */
export const PARTNER_FLOW_ACCOUNTS_SQL = `
  SELECT v.correspondent_account AS account, MAX(v.correspondent_bank) AS bank, COUNT(*)::int AS "count"
  ${CASHFLOW_OVERVIEW_SCOPE} AND ${EXTERNAL_FLOW_SQL}
    AND ${PARTNER_FLOW_KEY_SQL} = $5::text AND NULLIF(v.correspondent_account, '') IS NOT NULL
  GROUP BY 1 ORDER BY 3 DESC, 1`;
