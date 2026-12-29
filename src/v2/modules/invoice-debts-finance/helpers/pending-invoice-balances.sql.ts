/**
 * Số dư TK treo chờ hóa đơn theo đối tượng và chi nhánh. Cùng quy ước với sổ cái công nợ: tính bút toán chờ duyệt
 * và đã duyệt. Dương là còn chờ hóa đơn (Có trừ Nợ); âm là hóa đơn đã tất toán nhiều hơn số treo (hóa đơn về
 * trước phiếu nhập, hoặc giá hóa đơn cao hơn phiếu nhập).
 * `$1` TK treo gốc, `$2` chi nhánh (null là mọi chi nhánh), `$3` từ khóa ILIKE (null là không lọc).
 */
export const PENDING_INVOICE_BALANCES_SQL = `
  SELECT coalesce(l.partner_id::text, 'UNASSIGNED') || ':' || coalesce(l.branch_id::text, '') AS id,
         l.partner_id, l.branch_id,
         max(nullif(trim(bp.tax_code), '')) AS tax_code, max(bp.name) AS partner_name,
         max(b.code) AS branch_code, max(b.name) AS branch_name,
         sum(l.credit - l.debit) AS balance,
         coalesce(sum(l.credit - l.debit) FILTER (WHERE e.status = 'PENDING'), 0) AS pending_balance,
         to_char(min(e.entry_date), 'YYYY-MM-DD') AS first_entry_date,
         to_char(max(e.entry_date), 'YYYY-MM-DD') AS last_entry_date
    FROM journal_entry_lines_finance l
    JOIN journal_entries_finance e ON e.id = l.entry_id
    JOIN chart_of_accounts_management a ON a.id = l.account_id
    LEFT JOIN business_partners_management bp ON bp.id = l.partner_id
    LEFT JOIN branches_management b ON b.id = l.branch_id
   WHERE e.is_deleted = false AND e.status IN ('PENDING', 'POSTED')
     AND coalesce(a.base_account_id, a.id) = $1::uuid
     AND ($2::uuid IS NULL OR l.branch_id = $2::uuid)
     AND ($3::text IS NULL OR bp.name ILIKE $3 OR bp.tax_code ILIKE $3)
   GROUP BY l.partner_id, l.branch_id
  HAVING sum(l.credit - l.debit) <> 0`;

export const PENDING_INVOICE_TOTALS_SQL = `
  SELECT count(*) AS total, coalesce(sum(p.balance), 0) AS balance,
         coalesce(sum(p.pending_balance), 0) AS pending_balance
    FROM (${PENDING_INVOICE_BALANCES_SQL}) p`;

export const PENDING_INVOICE_PAGE_SQL = `
  SELECT p.* FROM (${PENDING_INVOICE_BALANCES_SQL}) p
   ORDER BY abs(p.balance) DESC, p.id LIMIT $4 OFFSET $5`;
