import type { DataSource } from 'typeorm';
import { casePayableCostSql } from '../helpers/case-payable.sql';
import { caseStatusNameSql } from '../helpers/case-status-label.helper';

export interface LegacyGrossProfitQuery {
  branchId?: string;
  from?: string;
  to?: string;
}

type Row = Record<string, unknown>;

/** Chiết khấu (TK 521) của một dòng lãi gộp, cùng cách tính với `summarizeJournal`. */
const LEDGER_DISCOUNT_JOIN = `
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(GREATEST(COALESCE((j->>'ChiPhi')::numeric, (j->>'GiaTriTien')::numeric, 0), 0)), 0) AS amount
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(gp.raw_data->'journal_items') = 'array'
          THEN gp.raw_data->'journal_items' ELSE '[]'::jsonb END) j
        WHERE trim(j->>'TaiKhoanNoCode') = '521'
      ) d ON true`;

/** Có vụ việc thì lấy số V2 đã lưu; không còn vụ việc thì lấy số sổ đã trừ chiết khấu. */
const REVENUE_SQL = `CASE WHEN c.id IS NULL THEN gp.doanh_thu - d.amount ELSE c.revenue END`;
const COST_SQL = `CASE WHEN c.id IS NULL THEN gp.chi_phi - d.amount ELSE c.cost END`;
const PROFIT_SQL = `CASE WHEN c.id IS NULL THEN gp.loi_nhuan ELSE c.profit END`;
/** HH chung đang nằm trong `COST_SQL`: chi phí trừ số phải trả. Dòng không có vụ việc thì 0. */
const GENERAL_COMMISSION_SQL = `COALESCE(c.cost - ${casePayableCostSql('c')}, 0)`;

/**
 * Đọc `kgara_gross_profit` (V1) nối vụ việc v2 đang hoạt động theo mã chứng từ + đơn vị KGara.
 * `page` và `pageSize` phải được chuẩn hóa thành số nguyên dương trước khi gọi.
 */
export async function readLegacyGrossProfit(
  ds: DataSource,
  f: LegacyGrossProfitQuery,
  page: number,
  pageSize: number,
): Promise<{ totals: Row[]; rows: Row[] }> {
  const params: unknown[] = [];
  const conds = ['true'];
  if (f.branchId) {
    params.push(f.branchId);
    conds.push(`c.branch_id = $${params.length}`);
  }
  if (f.from) {
    params.push(f.from);
    conds.push(`gp.report_from >= $${params.length}`);
  }
  if (f.to) {
    params.push(f.to);
    conds.push(`gp.report_to <= $${params.length}`);
  }
  const where = conds.join(' AND ');
  // Một vụ việc cho mỗi dòng lãi gộp (LATERAL): mã trùng không nhân dòng cả rows lẫn totals.
  const from = `FROM kgara_gross_profit gp
      LEFT JOIN LATERAL (
        SELECT c2.* FROM cases_garage c2
        WHERE c2.case_code = gp.vu_viec_code
          AND c2.branch_external_id = gp.branch_external_id
          AND c2.is_deleted = false
          AND c2.external_deleted_at IS NULL
        ORDER BY c2.updated_at DESC, c2.id ASC
        LIMIT 1
      ) c ON true${LEDGER_DISCOUNT_JOIN}`;

  const [totals, rows] = await Promise.all([
    ds.query<Row[]>(
      `SELECT COALESCE(SUM(${REVENUE_SQL}),0)::numeric AS revenue, COALESCE(SUM(${COST_SQL}),0)::numeric AS cost,
          COALESCE(SUM(${PROFIT_SQL}),0)::numeric AS profit, COUNT(*)::int AS cnt,
          COALESCE(SUM(${GENERAL_COMMISSION_SQL}),0)::numeric AS general_commission
         ${from} WHERE ${where}`,
      params,
    ),
    ds.query<Row[]>(
      `SELECT gp.id, gp.created_at, gp.updated_at, gp.vu_viec_code, gp.vu_viec_name, gp.ten_khach_hang,
          ${REVENUE_SQL} AS revenue, ${COST_SQL} AS cost, ${PROFIT_SQL} AS profit,
          ${GENERAL_COMMISSION_SQL} AS general_commission,
          c.id AS case_id, c.case_code, c.license_plate, c.customer_name, c.issued_at,
          c.completed_at, ${caseStatusNameSql('c')} AS status_name
         ${from} WHERE ${where}
         ORDER BY c.issued_at DESC NULLS LAST, gp.updated_at DESC, gp.id ASC
         LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params,
    ),
  ]);

  return { totals, rows };
}
