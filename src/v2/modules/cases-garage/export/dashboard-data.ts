import { vehicleKey } from '@/common/utils/vehicle-count-sql';
import { toVnWall } from '@/v2/core/platform/base/helpers/vn-time.util';
import type { CaseExportMeta, CaseExportRow } from './case-export.types';
import { classificationLabel, text } from './case-export.format';

export type BucketUnit = 'day' | 'week' | 'month';
type DateBasis = CaseExportMeta['dateBasis'];

const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, '0');

export interface DashboardRow {
  vehicleKey: string;
  /** Khách = (tài khoản KGara, mã khách); phiếu không có mã không gộp với phiếu nào. */
  customerKey: string;
  customerLabel: string;
  classification: string;
  /** Ngày xếp kỳ, là giờ tường VN đặt trong các getter UTC. */
  date: Date | null;
  revenue: number;
  cost: number;
  profit: number;
  received: number;
  paid: number;
  expected: number;
  planned: number;
}

export function toDashboardRow(
  { item, extra }: CaseExportRow,
  basis: DateBasis,
): DashboardRow {
  const received = item.receivedAt ?? item.issuedAt;
  const picked =
    basis === 'issued'
      ? item.issuedAt
      : basis === 'received'
        ? received
        : (item.completedAt ?? received);
  const code = item.customerCode?.trim();
  return {
    vehicleKey: vehicleKey(item.licensePlate, item.id),
    customerKey: code ? `${item.accountKey}|${code}` : item.id,
    customerLabel: `${text(item.customerName)} · ${item.accountKey}`,
    classification: classificationLabel(item),
    date: picked ? toVnWall(new Date(picked)) : null,
    revenue: item.revenue ?? 0,
    cost: item.cost ?? 0,
    profit: item.profit ?? 0,
    received: item.paidAmount ?? 0,
    paid: item.paidOutAmount,
    expected: extra.expectedIn,
    planned: extra.plannedOut,
  };
}

/** Tới 31 ngày gom theo ngày, tới 120 ngày theo tuần ISO, còn lại theo tháng. */
export function chooseBucketUnit(spanDays: number): BucketUnit {
  if (spanDays <= 31) return 'day';
  return spanDays <= 120 ? 'week' : 'month';
}

export function spanInDays(
  from: string | undefined,
  to: string | undefined,
  dates: Date[],
): number {
  const times = dates.map((d) => d.getTime());
  const start = from ? Date.parse(from) : Math.min(...times);
  const end = to ? Date.parse(to) : Math.max(...times);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.floor((end - start) / DAY_MS)) + 1;
}

export function bucketOf(
  date: Date,
  unit: BucketUnit,
): { key: string; label: string } {
  const y = date.getUTCFullYear();
  const m = pad(date.getUTCMonth() + 1);
  if (unit === 'month') return { key: `${y}-${m}`, label: `${m}/${y}` };
  const d = pad(date.getUTCDate());
  if (unit === 'day') return { key: `${y}-${m}-${d}`, label: `${d}/${m}` };
  const thursday = new Date(Date.UTC(y, date.getUTCMonth(), date.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const year = thursday.getUTCFullYear();
  const week = Math.ceil(
    ((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7,
  );
  return { key: `${year}-W${pad(week)}`, label: `Tuần ${pad(week)}/${year}` };
}

type SeriesField =
  | 'revenue'
  | 'cost'
  | 'profit'
  | 'received'
  | 'paid'
  | 'expected'
  | 'planned';

export type SeriesPoint = Record<SeriesField, number> & { label: string };

const SERIES_FIELDS: SeriesField[] = [
  'revenue',
  'cost',
  'profit',
  'received',
  'paid',
  'expected',
  'planned',
];

/** Chỉ các kỳ có dữ liệu, tăng dần. Phiếu không có ngày thì bỏ qua. */
export function buildSeries(
  rows: DashboardRow[],
  unit: BucketUnit,
): SeriesPoint[] {
  const buckets = new Map<string, SeriesPoint>();
  for (const row of rows) {
    if (!row.date) continue;
    const { key, label } = bucketOf(row.date, unit);
    let point = buckets.get(key);
    if (!point) {
      point = {
        label,
        revenue: 0,
        cost: 0,
        profit: 0,
        received: 0,
        paid: 0,
        expected: 0,
        planned: 0,
      };
      buckets.set(key, point);
    }
    for (const field of SERIES_FIELDS) point[field] += row[field];
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, point]) => point);
}

export interface NamedAmount {
  label: string;
  revenue: number;
  profit: number;
}

/** Gộp theo khóa, bỏ nhóm doanh thu không dương, lớn trước. */
export function rankByRevenue(
  rows: DashboardRow[],
  keyOf: (r: DashboardRow) => string,
  labelOf: (r: DashboardRow) => string,
): NamedAmount[] {
  const groups = new Map<string, NamedAmount>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key) ?? {
      label: labelOf(row),
      revenue: 0,
      profit: 0,
    };
    group.revenue += row.revenue;
    group.profit += row.profit;
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter((g) => g.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue);
}

export const countVehicles = (rows: DashboardRow[]): number =>
  new Set(rows.map((r) => r.vehicleKey)).size;
