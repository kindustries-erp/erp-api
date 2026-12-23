/**
 * Thu chi theo tháng và mục đích của các TK ngân hàng / sổ quỹ còn hiệu lực, cùng phạm vi với số dư
 * danh mục (`masterBalancesSql`): thu = `credit_amount`, chi = `debit_amount`, ngày theo `trans_date` (VN).
 * `$1` ngày đầu năm, `$2` chi nhánh của danh mục (null: mọi chi nhánh), `$3` nguồn BANK/CASH (null: cả hai).
 */
export const B03_FLOWS_SQL = `
  SELECT extract(month FROM v.trans_date)::int AS month,
         v.cashflow_purpose AS purpose,
         COALESCE(SUM(v.credit_amount), 0)::float8 AS "cashIn",
         COALESCE(SUM(v.debit_amount), 0)::float8 AS "cashOut"
    FROM cashflow_vouchers_management v
    LEFT JOIN finance_bank_accounts ba
      ON ba.id = v.bank_account_id AND ba.is_deleted = false
    LEFT JOIN finance_cash_books cb
      ON cb.id = v.cash_book_id AND cb.is_deleted = false
   WHERE v.is_deleted = false
     AND v.trans_date >= $1::date
     AND v.trans_date < ($1::date + interval '1 year')
     AND COALESCE(ba.id, cb.id) IS NOT NULL
     AND ($2::uuid IS NULL OR COALESCE(ba.branch_id, cb.branch_id) = $2::uuid)
     AND ($3::text IS NULL OR v.source_type = $3::text)
   GROUP BY 1, 2
`;
