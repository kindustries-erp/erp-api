/**
 * Tiền phụ tùng và tiền dịch vụ của phiếu: tổng `amount_before_tax` (trước chiết khấu phiếu) của
 * dòng còn hiệu lực, tách theo `product_type_code = 'PT'` như `splitRevenue` (rules/case-export.rules).
 * Phiếu không có dòng nào còn hiệu lực trả null.
 */
const ACTIVE_LINE_WHERE = `"l"."external_deleted_at" IS NULL AND COALESCE("l"."overrides" ->> '_deleted', 'false') <> 'true'`;

const PARTS_EXPR = `COALESCE(SUM("l"."amount_before_tax") FILTER (WHERE "l"."product_type_code" = 'PT'), 0)`;
const SERVICE_EXPR = `COALESCE(SUM("l"."amount_before_tax") FILTER (WHERE "l"."product_type_code" IS DISTINCT FROM 'PT'), 0)`;

const lineSplitSql = (expr: string) =>
  `(SELECT CASE WHEN COUNT(*) = 0 THEN NULL ELSE CAST(${expr} AS numeric(18,2)) END FROM case_lines_garage "l" WHERE "l"."case_id" = "c"."id" AND ${ACTIVE_LINE_WHERE})`;

/** Cột lọc, sắp xếp, tổng (alias `c` = cases_garage). */
export const PARTS_AMOUNT_SQL = lineSplitSql(PARTS_EXPR);
export const SERVICE_AMOUNT_SQL = lineSplitSql(SERVICE_EXPR);

/** Chiết khấu phiếu lưu trong báo giá. */
export const DISCOUNT_AMOUNT_SQL = `CAST(NULLIF("c"."quote_detail" ->> 'discountAmount', '') AS numeric(18,2))`;

/** Tiền chưa thuế sau chiết khấu = tổng phải thu − thuế GTGT. */
export const PRE_TAX_AMOUNT_SQL = `CAST("c"."total_amount_with_tax" - COALESCE("c"."vat_amount", 0) AS numeric(18,2))`;

/** Một truy vấn gộp cho cả trang: `$1` = mảng id vụ việc. */
export const CASE_LINE_SPLIT_ROWS_SQL = `SELECT "l"."case_id" AS "caseId", CAST(${PARTS_EXPR} AS float8) AS "parts", CAST(${SERVICE_EXPR} AS float8) AS "service" FROM case_lines_garage "l" WHERE "l"."case_id" = ANY($1::uuid[]) AND ${ACTIVE_LINE_WHERE} GROUP BY "l"."case_id"`;

export interface CaseLineSplit {
  parts: number;
  service: number;
}
