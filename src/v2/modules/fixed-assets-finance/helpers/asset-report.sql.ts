/**
 * Mọi biến động của sổ tài sản dạng (chi nhánh, loại, sổ, ngày, tăng giảm giá gốc, tăng giảm hao mòn).
 * Chi nhánh ban đầu của thẻ lấy từ phiếu điều chuyển đầu tiên; giá gốc ban đầu trừ ngược các lần điều chỉnh.
 */
export const ASSET_FLOWS_SQL = `
  WITH posted AS (
    SELECT * FROM fixed_asset_movements_finance WHERE status = 'POSTED' AND is_deleted = false
  ), flows AS (
    SELECT a.id AS asset_id,
           coalesce((SELECT p.branch_id FROM posted p WHERE p.asset_id = a.id AND p.movement_type = 'TRANSFER'
                      ORDER BY p.created_at LIMIT 1), a.branch_id) AS branch_id,
           CASE WHEN a.source_type = 'OPENING' THEN DATE '2026-12-31'
                ELSE (c.accepted_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date END AS day,
           'INCREASE' AS kind,
           a.original_cost - coalesce((SELECT sum(p.delta) FROM posted p WHERE p.asset_id = a.id), 0) AS cost,
           a.opening_accumulated AS accumulated
      FROM fixed_assets_finance a
      LEFT JOIN proc_order_acceptances_erp c ON c.id = a.acceptance_id
     WHERE a.is_deleted = false
    UNION ALL
    SELECT l.asset_id, r.branch_id, (l.period + INTERVAL '1 month - 1 day')::date, 'CHARGE', 0, l.amount
      FROM fixed_asset_run_lines_finance l
      JOIN fixed_asset_runs_finance r ON r.id = l.run_id AND r.is_deleted = false
    UNION ALL
    SELECT asset_id, branch_id, movement_date, 'TRANSFER_OUT', -original_cost, -accumulated
      FROM posted WHERE movement_type = 'TRANSFER' AND branch_id <> to_branch_id
    UNION ALL
    SELECT asset_id, to_branch_id, movement_date, 'TRANSFER_IN', original_cost, accumulated
      FROM posted WHERE movement_type = 'TRANSFER' AND branch_id <> to_branch_id
    UNION ALL
    SELECT asset_id, branch_id, movement_date, 'ADJUST', delta, 0 FROM posted WHERE movement_type = 'ADJUST'
    UNION ALL
    SELECT asset_id, branch_id, movement_date, 'DECREASE', -original_cost, -accumulated
      FROM posted WHERE movement_type IN ('DISPOSAL', 'LOSS')
  )`;

/** $1 từ ngày, $2 tới ngày, $3 chi nhánh. */
export const ASSET_REPORT_SQL = `${ASSET_FLOWS_SQL}
  SELECT f.branch_id AS "branchId", a.asset_class AS "assetClass", a.invoice_flag AS "invoiceFlag",
         CASE WHEN f.day < $1::date THEN 'OPENING' ELSE f.kind END AS kind,
         sum(f.cost)::float8 AS cost, sum(f.accumulated)::float8 AS accumulated,
         count(DISTINCT f.asset_id)::int AS assets
    FROM flows f JOIN fixed_assets_finance a ON a.id = f.asset_id
   WHERE f.day <= $2::date AND ($3::uuid IS NULL OR f.branch_id = $3::uuid)
   GROUP BY 1, 2, 3, 4`;

/** Số dư 211, 214, 242 trên sổ cái tới ngày $1; bút toán chờ duyệt để riêng. */
export const ASSET_LEDGER_SQL = `
  SELECT left(c.account_code, 3) AS account, l.branch_id AS "branchId",
         coalesce(l.invoice_flag, e.invoice_flag) AS "invoiceFlag",
         coalesce(sum(l.debit - l.credit) FILTER (WHERE e.status = 'POSTED'), 0)::float8 AS posted,
         coalesce(sum(l.debit - l.credit) FILTER (WHERE e.status = 'PENDING'), 0)::float8 AS pending
    FROM journal_entry_lines_finance l
    JOIN journal_entries_finance e ON e.id = l.entry_id AND e.is_deleted = false
    JOIN chart_of_accounts_management c ON c.id = l.account_id
   WHERE left(c.account_code, 3) IN ('211', '214', '242') AND e.status IN ('POSTED', 'PENDING')
     AND e.entry_date <= $1::date AND ($2::uuid IS NULL OR l.branch_id = $2::uuid)
   GROUP BY 1, 2, 3`;

/** Chi phí khấu hao, phân bổ theo chi nhánh chịu chi phí và tháng. $1, $2 là tháng; $3 chi nhánh. */
export const ASSET_EXPENSE_SQL = `
  SELECT to_char(l.period, 'YYYY-MM') AS period, (s.value->>'branchId')::uuid AS "branchId",
         a.asset_class AS "assetClass", sum((s.value->>'amount')::numeric)::float8 AS amount
    FROM fixed_asset_run_lines_finance l
    JOIN fixed_asset_runs_finance r ON r.id = l.run_id AND r.is_deleted = false
    JOIN fixed_assets_finance a ON a.id = l.asset_id
    CROSS JOIN LATERAL jsonb_array_elements(l.splits) AS s(value)
   WHERE l.period BETWEEN $1::date AND $2::date
     AND ($3::uuid IS NULL OR (s.value->>'branchId')::uuid = $3::uuid)
   GROUP BY 1, 2, 3 ORDER BY 1`;
