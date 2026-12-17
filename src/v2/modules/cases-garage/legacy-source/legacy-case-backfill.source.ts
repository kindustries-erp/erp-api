/**
 * Dữ liệu để so số đang lưu với quy tắc V2: câu đọc và đầu vào của planner.
 * Dùng chung cho script backfill và script kiểm bất biến.
 */
import {
  planCaseQuoteBackfill,
  type QuoteBackfillPlan,
} from '../helpers/case-quote-backfill.plan';

export type BackfillRow = Record<string, any>;

export const BACKFILL_CASES_SQL = `
SELECT g.*, k.raw_data AS v1_raw, gp.doanh_thu AS gp_revenue, gp.chi_phi AS gp_cost,
  gp.journal_items AS gp_journal, gp.found AS gp_found,
  (SELECT COALESCE(sum(s.amount), 0) FROM kgara_case_settlements s
    WHERE s.case_id = g.id AND s.settlement_type = 'RECEIPT') AS v1_receipts
FROM cases_garage g
JOIN kgara_cases k ON k.id = g.id
LEFT JOIN LATERAL (
  SELECT p.doanh_thu, p.chi_phi, p.raw_data->'journal_items' AS journal_items, true AS found
  FROM kgara_gross_profit p
  WHERE p.hd_phieu_dich_vu_id = k.hd_phieu_dich_vu_id
     OR (p.vu_viec_code = k.so_chung_tu AND p.branch_external_id = k.branch_external_id)
  ORDER BY p.updated_at DESC LIMIT 1) gp ON true
WHERE g.origin = 'KGARA_SYNC' ORDER BY g.id`;

export const BACKFILL_LINES_SQL = `
SELECT l.*
FROM case_lines_garage l JOIN cases_garage g ON g.id = l.case_id
WHERE g.origin = 'KGARA_SYNC' ORDER BY l.id`;

/** Một dòng của `BACKFILL_CASES_SQL` và các dòng hạng mục của nó → kế hoạch theo quy tắc V2. */
export function planStoredCase(
  row: BackfillRow,
  lines: readonly BackfillRow[],
): QuoteBackfillPlan {
  return planCaseQuoteBackfill(
    {
      status: row.status,
      raw: row.v1_raw,
      grossProfit: row.gp_found
        ? {
            revenue: row.gp_revenue,
            cost: row.gp_cost,
            journalItems: row.gp_journal,
          }
        : null,
      lines: lines
        .filter((l) => l.external_id && !l.external_deleted_at)
        .map((l) => ({
          productTypeCode: l.product_type_code,
          amountBeforeTax: l.amount_before_tax,
          costAllocationType: l.cost_allocation_type,
        })),
      receipts: Number(row.v1_receipts),
      completedAt: row.completed_at ?? null,
    },
    row.total_amount_with_tax,
    row.overrides ?? {},
  );
}
