import { PARTNER_DISPLAY_SQL } from './cashflow-management-columns';

/** Chuyển tiền giữa các tài khoản của công ty không phải thu chi. */
export const EXTERNAL_FLOW_SQL = `v.cashflow_purpose IS DISTINCT FROM 'INTERNAL_TRANSFER'`;

/**
 * Cùng phạm vi với báo cáo B03 (`B03_FLOWS_SQL`): TK ngân hàng / sổ quỹ còn hiệu lực, chi nhánh theo danh mục.
 * `$1` từ ngày, `$2` đến ngày, `$3` chi nhánh (null: mọi chi nhánh), `$4` nguồn BANK/CASH (null: cả hai).
 */
export const CASHFLOW_OVERVIEW_SCOPE = `
  FROM cashflow_vouchers_management v
  LEFT JOIN finance_bank_accounts ba
    ON ba.id = v.bank_account_id AND ba.is_deleted = false
  LEFT JOIN finance_cash_books cb
    ON cb.id = v.cash_book_id AND cb.is_deleted = false
 WHERE v.is_deleted = false
   AND v.trans_date BETWEEN $1::date AND $2::date
   AND COALESCE(ba.id, cb.id) IS NOT NULL
   AND ($3::uuid IS NULL OR COALESCE(ba.branch_id, cb.branch_id) = $3::uuid)
   AND ($4::text IS NULL OR v.source_type = $4::text)`;

const SUMS = `
  COALESCE(SUM(v.credit_amount), 0)::float8 AS "cashIn",
  COALESCE(SUM(v.debit_amount), 0)::float8 AS "cashOut"`;

/** Thu chi theo mục đích, gồm cả chuyển nội bộ (service tách riêng). */
export const CASHFLOW_OVERVIEW_PURPOSES_SQL = `
  SELECT v.cashflow_purpose AS purpose, COUNT(*)::int AS "count", ${SUMS}
  ${CASHFLOW_OVERVIEW_SCOPE} GROUP BY 1`;

/** Thu chi ngoài công ty và biến động số dư (`net`, gồm chuyển nội bộ) theo tháng. */
export const CASHFLOW_OVERVIEW_MONTHS_SQL = `
  SELECT to_char(v.trans_date, 'YYYY-MM') AS month,
    COALESCE(SUM(v.credit_amount) FILTER (WHERE ${EXTERNAL_FLOW_SQL}), 0)::float8 AS "cashIn",
    COALESCE(SUM(v.debit_amount) FILTER (WHERE ${EXTERNAL_FLOW_SQL}), 0)::float8 AS "cashOut",
    COALESCE(SUM(v.credit_amount - v.debit_amount), 0)::float8 AS net
  ${CASHFLOW_OVERVIEW_SCOPE} GROUP BY 1`;

/** Khoản chi lớn nhất. `$5` số dòng. */
export const CASHFLOW_OVERVIEW_TOP_OUT_SQL = `
  SELECT v.id, to_char(v.trans_date, 'YYYY-MM-DD') AS date, v.source_type AS "sourceType",
    ${PARTNER_DISPLAY_SQL} AS "partnerName", v.description,
    v.debit_amount::float8 AS amount
  ${CASHFLOW_OVERVIEW_SCOPE} AND v.debit_amount > 0 AND ${EXTERNAL_FLOW_SQL}
  ORDER BY v.debit_amount DESC, v.id LIMIT $5::int`;
