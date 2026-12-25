import { PARTNER_DEBTS_SQL } from './invoice-debts.sql';

/** Khóa dòng gộp: `GROUP:<id đối tác đại diện>`. */
export const DEBT_GROUP_PREFIX = 'GROUP:';

/**
 * Nhóm đối tác nối nhau bằng liên kết "Cùng một đối tượng" (kể cả nối bắc cầu). Mỗi đối tác trong nhóm
 * một dòng: `root_id` là id nhỏ nhất của nhóm, `member_count` là số đối tác của nhóm. Liên kết
 * "Có liên quan" không gộp. Đối tác không có liên kết không xuất hiện.
 */
export const PARTNER_GROUPS_SQL = `(
WITH RECURSIVE edge AS (
  SELECT partner_id AS a, related_partner_id AS b
    FROM business_partner_links_management
   WHERE is_deleted = false AND link_type = 'SAME_ENTITY'
  UNION ALL
  SELECT related_partner_id, partner_id
    FROM business_partner_links_management
   WHERE is_deleted = false AND link_type = 'SAME_ENTITY'),
walk(id, root) AS (
  SELECT a, a FROM edge
  UNION
  SELECT e.b, w.root FROM walk w JOIN edge e ON e.a = w.id)
SELECT id AS partner_id, MIN(root::text) AS root_id, COUNT(DISTINCT root)::int AS member_count
  FROM walk GROUP BY id)`;

/** Khóa dòng công nợ (MST, không có MST thì `PARTNER:<id>`) của từng đối tác thuộc một nhóm. */
const KEY_GROUPS_SQL = `(
SELECT COALESCE(NULLIF(TRIM(bp.tax_code), ''), 'PARTNER:' || bp.id::text) AS key,
       MIN(g.root_id) AS root_id, MAX(g.member_count) AS member_count
  FROM business_partners_management bp
  JOIN ${PARTNER_GROUPS_SQL} g ON g.partner_id = bp.id
 WHERE bp.is_deleted = false
 GROUP BY 1)`;

/**
 * Bảng nguồn `p` khi xem gộp: các dòng công nợ của cùng một nhóm cộng thành một dòng mang tên đối tác
 * đại diện; dòng không thuộc nhóm nào giữ nguyên. `members` liệt kê các dòng đã gộp.
 */
export const PARTNER_GROUP_DEBTS_SQL = `(
SELECT COALESCE('${DEBT_GROUP_PREFIX}' || k.root_id, d.id) AS id,
       COALESCE(MAX(NULLIF(TRIM(rp.tax_code), '')), MAX(d.tax_code)) AS tax_code,
       COALESCE(MAX(rp.name), MAX(d.partner_name)) AS partner_name,
       COALESCE(MAX(k.root_id), MAX(d.partner_id)) AS partner_id,
       SUM(d.invoice_count)::int AS invoice_count,
       SUM(d.total_amount) AS total_amount,
       SUM(d.paid_amount) AS paid_amount,
       SUM(d.balance_amount) AS balance_amount,
       MAX(d.max_aging_days) AS max_aging_days,
       MAX(d.last_invoice_date) AS last_invoice_date,
       SUM(d.ledger_debit) AS ledger_debit,
       SUM(d.ledger_credit) AS ledger_credit,
       SUM(d.ledger_balance) AS ledger_balance,
       SUM(d.ledger_balance_y1) AS ledger_balance_y1,
       SUM(d.ledger_balance_y0) AS ledger_balance_y0,
       SUM(d.pending_balance) AS pending_balance,
       SUM(d.difference_amount) AS difference_amount,
       COALESCE(MAX(k.member_count), 1) AS member_count,
       CASE WHEN MAX(k.root_id) IS NULL THEN NULL
            ELSE json_agg(json_build_object(
                   'id', d.id, 'taxCode', d.tax_code, 'partnerName', d.partner_name,
                   'ledgerBalance', d.ledger_balance, 'balanceAmount', d.balance_amount)
                 ORDER BY d.ledger_balance DESC, d.id) END AS members
  FROM ${PARTNER_DEBTS_SQL} d
  LEFT JOIN ${KEY_GROUPS_SQL} k ON k.key = d.id
  LEFT JOIN business_partners_management rp ON rp.id::text = k.root_id
 GROUP BY 1)`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Điều kiện chọn dòng sổ cái của cả nhóm; khóa không phải uuid thì không khớp dòng nào. */
export const ledgerGroupCondition = (
  key: string,
): { sql: string; params: Record<string, string> } | null => {
  if (!key.startsWith(DEBT_GROUP_PREFIX)) return null;
  const rootId = key.slice(DEBT_GROUP_PREFIX.length);
  if (!UUID.test(rootId)) return { sql: 'false', params: {} };
  return {
    sql: `l.partner_id IN (SELECT pg.partner_id FROM ${PARTNER_GROUPS_SQL} pg WHERE pg.root_id = :partnerKey)`,
    params: { partnerKey: rootId },
  };
};
