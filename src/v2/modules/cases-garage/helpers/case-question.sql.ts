import { normalizeSqlTextExpr } from '@/common/utils/query-builder.util';
import { CASE_PERIOD_AT_SQL } from './case-list-order';
import { OUTSTANDING_SQL } from './case-query.money';
import { CASE_VOUCHER_SHARES_SQL } from './case-voucher-shares.sql';

/** Cùng quy tắc với `compactText`. */
const COMPACT_SQL = (column: string) =>
  `regexp_replace(${normalizeSqlTextExpr(column)}, '[^a-z0-9]', '', 'g')`;

/** Biển số ngắn hơn mức này dễ trùng nhầm với số khác trong câu hỏi. */
const MIN_PLATE = 7;

const SELECT_CASE = `
SELECT c.id, c.case_code AS code, c.status, c.license_plate AS plate,
       c.customer_name AS customer,
       to_char(${CASE_PERIOD_AT_SQL} AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day`;

/** Phiếu dịch vụ ở mọi trạng thái, cùng phạm vi với danh sách. $1 chi nhánh. */
const VISIBLE = `c.is_deleted = false AND c.external_deleted_at IS NULL
   AND ($1::uuid IS NULL OR c.branch_id = $1::uuid)`;

const NEWEST_FIRST = `ORDER BY ${CASE_PERIOD_AT_SQL} DESC NULLS LAST, c.id`;

/** $2 câu hỏi đã rút gọn, có chứa cả biển số. */
export const CASES_BY_PLATE_SQL = `${SELECT_CASE}
  FROM cases_garage c
 WHERE ${VISIBLE}
   AND length(${COMPACT_SQL('c.license_plate')}) >= ${MIN_PLATE}
   AND ${COMPACT_SQL('c.license_plate')} ~ '[a-z]'
   AND position(${COMPACT_SQL('c.license_plate')} IN $2::text) > 0
 ${NEWEST_FIRST}`;

/** $2 các mẫu `%<đuôi mã>`. */
export const CASES_BY_CODE_SQL = `${SELECT_CASE}
  FROM cases_garage c
 WHERE ${VISIBLE} AND ${COMPACT_SQL('c.case_code')} LIKE ANY($2::text[])
 ${NEWEST_FIRST}`;

/** $2 các mẫu tên đã bỏ dấu. */
export const CASES_BY_NAME_SQL = `${SELECT_CASE}
  FROM cases_garage c
 WHERE ${VISIBLE}
   AND (${['customer_name', 'voucher_customer_name', 'payer_name']
     .map((column) => `${normalizeSqlTextExpr(`c.${column}`)} LIKE ANY($2)`)
     .join(' OR ')})
 ${NEWEST_FIRST}`;

/**
 * $2 các số tiền, so với số đã làm tròn tới đồng như trên màn hình. `matchedBy` là các khoản bằng số đã hỏi; phiếu thu chi so cả tổng phiếu và phần chia
 * cho phiếu dịch vụ, bỏ phiếu đã hủy.
 */
export const CASES_BY_AMOUNT_SQL = `
WITH shares AS (${CASE_VOUCHER_SHARES_SQL}), hits AS (
  SELECT sh.case_id, array_agg(DISTINCT v.voucher_type::text) AS kinds,
         array_agg(DISTINCT v.voucher_code::text) AS codes
    FROM shares sh JOIN cashflow_vouchers_garage v ON v.id = sh.voucher_id
   WHERE v.is_deleted = false AND v.status <> 'CANCELLED'
     AND (round(sh.amount) = ANY($2::numeric[]) OR round(v.amount) = ANY($2::numeric[]))
   GROUP BY sh.case_id
), matched AS (
  SELECT c.id, h.codes, array_remove(ARRAY[
           CASE WHEN round(c.total_amount_with_tax) = ANY($2::numeric[]) THEN 'TOTAL' END,
           CASE WHEN round(c.customer_receivable_amount) = ANY($2::numeric[]) THEN 'CUSTOMER' END,
           CASE WHEN round(c.insurer_receivable_amount) = ANY($2::numeric[]) THEN 'INSURER' END,
           CASE WHEN round(${OUTSTANDING_SQL}) = ANY($2::numeric[]) THEN 'OUTSTANDING' END
         ], NULL) || coalesce(h.kinds, '{}') AS "matchedBy"
    FROM cases_garage c LEFT JOIN hits h ON h.case_id = c.id
   WHERE ${VISIBLE}
)
${SELECT_CASE}, m."matchedBy", coalesce(m.codes, '{}') AS "voucherCodes"
  FROM matched m JOIN cases_garage c ON c.id = m.id
 WHERE cardinality(m."matchedBy") > 0
 ${NEWEST_FIRST}`;
