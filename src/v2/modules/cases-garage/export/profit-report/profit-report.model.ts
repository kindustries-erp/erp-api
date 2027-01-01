import { toVnWall } from '@/v2/core/platform/base/helpers/vn-time.util';
import type { CaseListItem } from '../../dto/case-list.types';
import type { CaseListFilter } from '../../services/case-list-query.service';
import { CaseSource, CaseStatus } from '../../entities/case-garage.enums';
import { isOjAccount } from '../../helpers/case-oj-classification.helper';
import { excelDate } from '../case-export.format';

const OJ_CODES = ['OJ', 'OJ_NGOAI'];

export interface ProfitTotals {
  revenue: number;
  cost: number;
  profit: number;
}

export interface ProfitReportRow extends ProfitTotals {
  completedDate: Date | null;
  caseCode: string;
  customerName: string;
  caseName: string;
}

export interface ProfitReportMonth {
  /** `MM/YYYY` theo giờ Việt Nam. */
  label: string;
  totals: ProfitTotals;
  rows: ProfitReportRow[];
}

export interface ProfitReportModel {
  totals: ProfitTotals;
  months: ProfitReportMonth[];
  caseCount: number;
}

type ProfitCase = Pick<
  CaseListItem,
  | 'accountKey'
  | 'caseCode'
  | 'classification'
  | 'completedAt'
  | 'cost'
  | 'customerName'
  | 'discountAmount'
  | 'excludeFromReports'
  | 'generalCommissionAmount'
  | 'issuedAt'
  | 'licensePlate'
  | 'preTaxAmount'
  | 'profit'
  | 'revenue'
  | 'vehicleModelName'
  | 'voucherCustomerName'
>;

/** Phiếu Hoàn thành trong kỳ theo ngày hoàn thành, cũ trước mới sau. Bỏ tài khoản OJ ngay từ truy vấn. */
export function toProfitReportFilter(
  branchId: string | undefined,
  range: { from?: string; to?: string },
): CaseListFilter {
  return {
    branchId,
    caseSource: CaseSource.REGULAR,
    sort: 'completedAt,caseCode',
    column_filters: JSON.stringify({ status: [CaseStatus.COMPLETED] }),
    date_ranges:
      range.from || range.to
        ? JSON.stringify({ completedAt: range })
        : undefined,
  };
}

/** Phiếu OJ gồm tài khoản KGara OJ (GN-*) và phiếu GR-* phân loại OJ. */
const isOjCase = (c: ProfitCase): boolean =>
  isOjAccount(c.accountKey) ||
  OJ_CODES.includes(c.classification?.trim().toUpperCase() ?? '');

const pad = (n: number) => String(n).padStart(2, '0');

function serviceDate(value: string | null): string {
  const d = excelDate(value);
  return d
    ? `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`
    : '';
}

/** Tên vụ việc như file KGara: `Biển số: … Xe … Ngày dịch vụ: …`; phần thiếu dữ liệu thì bỏ. */
export function profitCaseName(c: ProfitCase): string {
  const date = serviceDate(c.issuedAt);
  return [
    c.licensePlate?.trim() && `Biển số: ${c.licensePlate.trim()}`,
    c.vehicleModelName?.trim() && `Xe ${c.vehicleModelName.trim()}`,
    date && `Ngày dịch vụ: ${date}`,
  ]
    .filter(Boolean)
    .join(' ');
}

const zero = (): ProfitTotals => ({ revenue: 0, cost: 0, profit: 0 });

function add(total: ProfitTotals, row: ProfitTotals): void {
  total.revenue += row.revenue;
  total.cost += row.cost;
  total.profit += row.profit;
}

/**
 * Số tiền theo cách trình bày của mẫu 02-DTCP: doanh thu chưa trừ chiết khấu, chiết khấu nằm trong
 * chi phí, lãi gộp giữ nguyên. Doanh thu V2 đã trừ chiết khấu (bằng tiền chưa thuế sau chiết khấu)
 * mới cộng lại; doanh thu còn nguyên chiết khấu thì chi phí đã gồm khoản này, cộng nữa là tính hai lần.
 */
function profitAmounts(c: ProfitCase): ProfitTotals {
  const revenue = c.revenue ?? 0;
  const isNet =
    c.preTaxAmount !== null &&
    // Số phải thu của phiếu có nội bộ thanh toán đã bớt khoản này, doanh thu thì chưa.
    [0, c.generalCommissionAmount ?? 0].some(
      (internal) => Math.abs(revenue - c.preTaxAmount! - internal) < 1,
    );
  const discount = isNet ? (c.discountAmount ?? 0) : 0;
  return {
    revenue: revenue + discount,
    cost: (c.cost ?? 0) + discount,
    profit: c.profit ?? 0,
  };
}

/** Gom phiếu theo tháng hoàn thành, giữ thứ tự đầu vào; bỏ phiếu OJ và phiếu loại khỏi báo cáo. */
export function buildProfitReportModel(cases: ProfitCase[]): ProfitReportModel {
  const months = new Map<string, ProfitReportMonth>();
  const totals = zero();
  let caseCount = 0;
  for (const c of cases) {
    if (!c.completedAt || c.excludeFromReports || isOjCase(c)) continue;
    const wall = toVnWall(new Date(c.completedAt));
    const label = `${pad(wall.getUTCMonth() + 1)}/${wall.getUTCFullYear()}`;
    const row: ProfitReportRow = {
      completedDate: excelDate(c.completedAt),
      caseCode: c.caseCode ?? '',
      customerName:
        c.voucherCustomerName?.trim() || c.customerName?.trim() || '',
      caseName: profitCaseName(c),
      ...profitAmounts(c),
    };
    const month = months.get(label) ?? { label, totals: zero(), rows: [] };
    months.set(label, month);
    month.rows.push(row);
    add(month.totals, row);
    add(totals, row);
    caseCount += 1;
  }
  return { totals, months: [...months.values()], caseCount };
}

/** Dòng kỳ dưới tiêu đề: trọn một tháng thì `Tháng MM/YYYY`, còn lại ghi khoảng ngày. */
export function profitPeriodLabel(from?: string, to?: string): string {
  const show = (day: string) => day.split('-').reverse().join('/');
  if (from && to) {
    const [y, m] = from.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const month = from.slice(0, 7);
    return from === `${month}-01` && to === `${month}-${pad(lastDay)}`
      ? `Tháng ${pad(m)}/${y}`
      : `Từ ngày ${show(from)} đến ngày ${show(to)}`;
  }
  if (from) return `Từ ngày ${show(from)}`;
  return to ? `Đến ngày ${show(to)}` : 'Tất cả các kỳ';
}
