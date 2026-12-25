/**
 * Lớp sổ cái của công nợ: dòng bút toán tài khoản 131 (phải thu) và 331 (phải trả).
 * Tính cả bút toán chờ duyệt lẫn đã duyệt; bút toán bị từ chối, hủy hoặc đã xóa không tính.
 * Tham số: `:acct` (`131%` hoặc `331%`), `:sign` (1 với 131: Nợ trừ Có; -1 với 331: Có trừ Nợ),
 * `:branchId` (chi nhánh của dòng, null là toàn công ty), `:y` (0, 1 hoặc null là mọi dòng).
 */
const LEDGER_FROM = `
  FROM journal_entry_lines_finance l
  JOIN journal_entries_finance e ON e.id = l.entry_id
  JOIN chart_of_accounts_management a ON a.id = l.account_id
  LEFT JOIN business_partners_management bp ON bp.id = l.partner_id
 WHERE e.is_deleted = false AND e.status IN ('PENDING', 'POSTED')
   AND a.account_code LIKE :acct
   AND (CAST(:branchId AS uuid) IS NULL OR l.branch_id = CAST(:branchId AS uuid))
   AND (CAST(:y AS smallint) IS NULL OR COALESCE(l.invoice_flag, 0) = CAST(:y AS smallint))`;

/** Khóa gom đối tác: MST, không có MST thì theo id đối tác, dòng chưa gắn đối tượng gom một dòng riêng. */
export const LEDGER_UNASSIGNED_KEY = 'UNASSIGNED';
export const LEDGER_PARTNER_PREFIX = 'PARTNER:';
const LEDGER_KEY = `COALESCE(NULLIF(TRIM(bp.tax_code), ''), '${LEDGER_PARTNER_PREFIX}' || bp.id::text, '${LEDGER_UNASSIGNED_KEY}')`;
const NET = `(l.debit - l.credit) * CAST(:sign AS int)`;

/** Một dòng cho mỗi đối tác trên sổ cái. */
export const LEDGER_DEBTS_SQL = `(
SELECT ${LEDGER_KEY} AS id,
       MAX(NULLIF(TRIM(bp.tax_code), '')) AS tax_code,
       MAX(bp.name) AS partner_name,
       MAX(bp.id::text) AS partner_id,
       COALESCE(SUM(l.debit), 0) AS ledger_debit,
       COALESCE(SUM(l.credit), 0) AS ledger_credit,
       COALESCE(SUM(${NET}), 0) AS ledger_balance,
       COALESCE(SUM(${NET}) FILTER (WHERE l.invoice_flag = 1), 0) AS ledger_balance_y1,
       COALESCE(SUM(${NET}) FILTER (WHERE COALESCE(l.invoice_flag, 0) = 0), 0) AS ledger_balance_y0,
       COALESCE(SUM(${NET}) FILTER (WHERE e.status = 'PENDING'), 0) AS pending_balance
  ${LEDGER_FROM}
 GROUP BY 1)`;

/** Điều kiện chọn dòng sổ cái của một đối tác theo khóa `id` của danh sách. */
export const ledgerPartnerCondition = (
  key: string,
): { sql: string; params: Record<string, string> } => {
  if (key === LEDGER_UNASSIGNED_KEY)
    return { sql: 'l.partner_id IS NULL', params: {} };
  if (key.startsWith(LEDGER_PARTNER_PREFIX))
    return {
      sql: 'l.partner_id::text = :partnerKey',
      params: { partnerKey: key.slice(LEDGER_PARTNER_PREFIX.length) },
    };
  return {
    sql: 'TRIM(bp.tax_code) = :partnerKey',
    params: { partnerKey: key },
  };
};

/** Sổ chi tiết: từng dòng 131/331 kèm bút toán và chứng từ nguồn. Thêm điều kiện đối tác rồi sắp theo ngày. */
export const LEDGER_LINES_SELECT = `
SELECT l.id, e.id AS entry_id, e.entry_no, e.entry_date, e.status,
       e.source_type, e.source_id, COALESCE(l.description, e.description) AS description,
       a.account_code, COALESCE(l.invoice_flag, 0) AS invoice_flag,
       l.debit, l.credit, l.branch_id
  ${LEDGER_FROM}`;
export const LEDGER_LINES_COUNT = `SELECT COUNT(*) AS total ${LEDGER_FROM}`;
