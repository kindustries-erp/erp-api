/**
 * Phải trả trên dashboard V1. Chi phí hiển thị đã gồm HH chung, còn công nợ phải trả tạm chưa gồm
 * khoản đó (KGara chưa ghi nhận phải trả, chờ kế toán xác nhận): phải trả = chi phí − HH chung.
 */
import { SelectQueryBuilder, ObjectLiteral } from 'typeorm';
import {
  commissionSql,
  paidAdjustmentSql,
} from '../utils/kgara-commission.sql';
import { DASHBOARD_RECORDED_COST } from './kgara-case-money-sql.helper';

const GROUPS = ['suaChuaChung', 'kyGuiNoiBo', 'oj', 'other'] as const;
type Group = (typeof GROUPS)[number];

/** Cùng khóa với số đã chi theo nhóm của dashboard. */
export type DashboardCostBuckets = Record<
  | 'total'
  | 'withInvoice'
  | 'noInvoice'
  | Group
  | `${Group}WithInvoice`
  | `${Group}NoInvoice`,
  number
>;

const GROUP_SQL = `CASE WHEN c.classification = 'SUA_CHUA_CHUNG' THEN 'suaChuaChung' WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') THEN 'kyGuiNoiBo' WHEN c.classification IN ('OJ', 'OJ_NGOAI') THEN 'oj' ELSE 'other' END`;
const HAS_INVOICE_SQL = `COALESCE((c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0, false)`;
const MONTH_SQL = "TO_CHAR(c.ngay_hoan_thanh_cong_viec, 'YYYY-MM')";

export interface CommissionAmountRow {
  month: string;
  group: Group;
  hasInvoice: boolean;
  general: string | number | null;
  commissionPaid?: string | number | null;
}

export interface DashboardCommissionBuckets {
  /** HH chung: nằm trong chi phí hiển thị nhưng không nằm trong phải trả. */
  general: Record<string, DashboardCostBuckets>;
  /** Số cộng vào tổng settlement PAYMENT: hoa hồng trả ngoài, trừ chi vượt phần NCC (có thể âm). */
  paid: Record<string, DashboardCostBuckets>;
}

export function addCostBuckets(
  a: DashboardCostBuckets = emptyCostBuckets(),
  b: DashboardCostBuckets = emptyCostBuckets(),
): DashboardCostBuckets {
  const sum = emptyCostBuckets();
  for (const key of Object.keys(sum) as (keyof DashboardCostBuckets)[]) {
    sum[key] = a[key] + b[key];
  }
  return sum;
}

export function emptyCostBuckets(): DashboardCostBuckets {
  const buckets = { total: 0, withInvoice: 0, noInvoice: 0 } as Record<
    string,
    number
  >;
  for (const group of GROUPS) {
    buckets[group] = 0;
    buckets[`${group}WithInvoice`] = 0;
    buckets[`${group}NoInvoice`] = 0;
  }
  return buckets as DashboardCostBuckets;
}

export function bucketCommissionAmounts(
  rows: readonly CommissionAmountRow[],
  field: 'general' | 'commissionPaid',
): Record<string, DashboardCostBuckets> {
  const byMonth: Record<string, DashboardCostBuckets> = {};
  for (const row of rows) {
    const buckets = (byMonth[row.month] ??= emptyCostBuckets());
    const amount = Number(row[field]) || 0;
    const suffix = row.hasInvoice ? 'WithInvoice' : 'NoInvoice';
    buckets.total += amount;
    buckets[row.hasInvoice ? 'withInvoice' : 'noInvoice'] += amount;
    buckets[row.group] += amount;
    buckets[`${row.group}${suffix}`] += amount;
  }
  return byMonth;
}

/** HH chung và hoa hồng đã trả theo tháng, nhóm, trên phạm vi lọc của truy vấn dashboard (chưa group). */
export async function loadCommissionBuckets<T extends ObjectLiteral>(
  scopedQuery: SelectQueryBuilder<T>,
): Promise<DashboardCommissionBuckets> {
  const rows: CommissionAmountRow[] = await scopedQuery
    .clone()
    .select(MONTH_SQL, 'month')
    .addSelect(GROUP_SQL, 'group')
    .addSelect(HAS_INVOICE_SQL, 'hasInvoice')
    .addSelect(`SUM(${commissionSql('c', 'general')})`, 'general')
    .addSelect(
      `SUM(${paidAdjustmentSql('c', DASHBOARD_RECORDED_COST)})`,
      'commissionPaid',
    )
    .groupBy(MONTH_SQL)
    .addGroupBy(GROUP_SQL)
    .addGroupBy(HAS_INVOICE_SQL)
    .getRawMany();
  return {
    general: bucketCommissionAmounts(rows, 'general'),
    paid: bucketCommissionAmounts(rows, 'commissionPaid'),
  };
}

/** Vụ việc có theo dõi công nợ (alias "c" = kgara_cases). Vụ "không tính công nợ" không vào đã thu, đã chi, phải trả. */
export const DEBT_TRACKED_SQL = '(c.exclude_from_debt IS NOT TRUE)';

/** Đã thu theo tháng, chỉ vụ có theo dõi công nợ (cùng phạm vi với tổng phải thu `tienCoThue`). */
export const DEBT_TRACKED_PAID_SQL = `SUM(CASE WHEN ${DEBT_TRACKED_SQL} THEN COALESCE(c.tien_da_thanh_toan, 0) ELSE 0 END)`;

/** Chi phí thuộc công nợ = chi phí − chi phí của vụ không tính công nợ. */
export function debtTrackedCost(
  cost: number,
  excludedDebtCost: number,
): number {
  return Math.max(0, cost - excludedDebtCost);
}

export function unpaidCost(
  cost: number,
  general: number,
  paid: number,
): number {
  return Math.max(0, cost - general - paid);
}

/** Tỷ lệ đã chi trên phần phải trả, một chữ số lẻ; không có gì phải trả thì 100. */
export function costPaidRate(
  cost: number,
  general: number,
  paid: number,
): number {
  const payable = cost - general;
  return payable > 0
    ? Math.min(100, Math.round((paid / payable) * 1000) / 10)
    : 100;
}
