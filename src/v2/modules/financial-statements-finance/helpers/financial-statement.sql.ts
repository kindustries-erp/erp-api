/**
 * Câu SQL chỉ đọc trên bút toán V2 (`journal_entries_finance`, `journal_entry_lines_finance`).
 * Tham số chung: $3 chi nhánh (null = toàn công ty), $4 trạng thái bút toán, $5 cờ sổ Y (null = cả hai).
 * Dòng không có chi nhánh chỉ tính khi xem toàn công ty.
 */
const SCOPE_JOIN = `
  FROM journal_entry_lines_finance l
  JOIN journal_entries_finance e
    ON e.id = l.entry_id AND e.is_deleted = false AND e.status = ANY($4::varchar[])
  JOIN chart_of_accounts_management a ON a.id = l.account_id
  LEFT JOIN chart_of_accounts_management b ON b.id = a.base_account_id
 WHERE e.entry_date <= $2::date
   AND ($3::uuid IS NULL OR l.branch_id = $3::uuid)
   AND ($5::smallint IS NULL OR l.invoice_flag = $5::smallint)
`;

/**
 * Phát sinh theo tháng của từng TK gốc trong năm ($1 = ngày đầu năm, $2 = ngày cuối năm);
 * tháng 0 gộp mọi phát sinh trước đầu năm (số dư đầu năm).
 */
export const ACCOUNT_MONTHS_SQL = `
SELECT coalesce(b.account_code, a.account_code) AS "code",
       CASE WHEN e.entry_date < $1::date THEN 0
            ELSE extract(month FROM e.entry_date)::int END AS "month",
       sum(l.debit)::float8 AS "debit",
       sum(l.credit)::float8 AS "credit"
  ${SCOPE_JOIN}
 GROUP BY 1, 2
`;

/** Cân đối số phát sinh theo TK chi tiết ($1 = từ ngày, $2 = đến ngày). */
export const TRIAL_BALANCE_SQL = `
SELECT a.id AS "accountId",
       a.account_code AS "accountCode",
       a.account_name AS "accountName",
       coalesce(b.account_code, a.account_code) AS "baseCode",
       coalesce(b.account_name, a.account_name) AS "baseName",
       coalesce(b.account_type, a.account_type) AS "accountType",
       coalesce(sum(l.debit - l.credit) FILTER (WHERE e.entry_date < $1::date), 0)::float8 AS "opening",
       coalesce(sum(l.debit) FILTER (WHERE e.entry_date >= $1::date), 0)::float8 AS "debit",
       coalesce(sum(l.credit) FILTER (WHERE e.entry_date >= $1::date), 0)::float8 AS "credit"
  ${SCOPE_JOIN}
 GROUP BY a.id, a.account_code, a.account_name, b.account_code, b.account_name, b.account_type, a.account_type
 ORDER BY 4, 2
`;
