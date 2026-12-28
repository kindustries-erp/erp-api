/**
 * Phép kiểm thuần cho script bất biến: quy tắc từng dòng, tổng, tháng Việt Nam
 * và phân loại chỗ số V2 khác cột V1 đã lưu.
 */
import { CaseStatus } from '../entities/case-garage.enums';
import { differs, toAmount } from '../rules/case-money.rules';
import { toVnWall } from '@/v2/core/platform/base/helpers/vn-time.util';

const zero = (v: unknown): number => toAmount(v) ?? 0;

export const sumOf = <T>(rows: readonly T[], read: (row: T) => unknown) =>
  rows.reduce((total, row) => total + zero(read(row)), 0);

/** `YYYY-MM` theo lịch Việt Nam. */
export const vnMonthKey = (instant: Date): string =>
  toVnWall(instant).toISOString().slice(0, 7);

export interface CaseRuleRow {
  status: string;
  revenue: number | null;
  cost: number | null;
  profit: number | null;
  outstandingAmount: number | null;
}

/** Quy tắc phải đúng trên từng dòng đang hiển thị; trả mã các quy tắc bị vi phạm. */
export function rowRuleViolations(row: CaseRuleRow): string[] {
  const found: string[] = [];
  if (row.status !== String(CaseStatus.COMPLETED)) {
    if ([row.revenue, row.cost, row.profit].some((v) => v !== null)) {
      found.push('RESULT_BEFORE_COMPLETION');
    }
    if (row.outstandingAmount !== null) {
      found.push('OUTSTANDING_BEFORE_COMPLETION');
    }
    return found;
  }
  if (row.cost === null) found.push('COMPLETED_WITHOUT_COST');
  if (
    row.revenue !== null &&
    (row.profit === null || differs(row.profit, row.revenue - zero(row.cost)))
  ) {
    found.push('PROFIT_NOT_REVENUE_MINUS_COST');
  }
  return found;
}

export const V1_DIFF_FIELDS = [
  'total',
  'paid',
  'outstanding',
  'revenue',
  'cost',
  'profit',
] as const;
export type V1DiffField = (typeof V1_DIFF_FIELDS)[number];

export type MoneySet = Record<V1DiffField, unknown>;

/** Số nguồn đọc độc lập với cột V2 đang lưu. */
export interface V1DiffSources {
  status: string;
  receipts: number;
  /** Thu dư theo từng bên; bên kia còn nợ thì còn phải thu lớn hơn `tổng − đã thu`. */
  overCollected?: number;
  /** Chiết khấu TK 521 trên bút toán lãi gộp. */
  discount: number;
  /** HH chung của phiếu hoàn thành (KGara `TienFeedback`), nằm trong chi phí V2. */
  generalCommission: number;
  /** Doanh thu, chi phí của dòng lãi gộp; không có dòng thì null. */
  ledger: { revenue: unknown; cost: unknown } | null;
  /** `TongTienHang` trên payload KGara. */
  headerRevenue: unknown;
}

export const UNEXPLAINED = 'UNEXPLAINED';

const same = (a: unknown, b: unknown) => !differs(zero(a), zero(b));

function resultCause(
  field: 'revenue' | 'cost',
  v2: MoneySet,
  v1: MoneySet,
  src: V1DiffSources,
): string {
  const added = field === 'cost' ? src.generalCommission : 0;
  const booked = src.ledger ? toAmount(src.ledger[field]) : null;
  if (booked === null) {
    const expected = field === 'revenue' ? src.headerRevenue : added;
    return same(v2[field], expected) ? 'NO_LEDGER' : UNEXPLAINED;
  }
  if (!same(v2[field], booked - src.discount + added)) return UNEXPLAINED;
  // V1 cũng cộng HH chung vào chi phí, nên chỗ lệch do chiết khấu là V1 = số sổ + HH chung.
  return src.discount > 0 && same(v1[field], booked + added)
    ? 'DISCOUNT_TK521'
    : 'V1_DIFFERS_FROM_LEDGER';
}

function cause(
  field: V1DiffField,
  v2: MoneySet,
  v1: MoneySet,
  src: V1DiffSources,
): string {
  if (field === 'total') return UNEXPLAINED;
  if (field === 'paid') {
    return same(v2.paid, src.receipts) ? 'ERP_RECEIPTS_ONLY' : UNEXPLAINED;
  }
  const completed = src.status === String(CaseStatus.COMPLETED);
  if (!completed) {
    return toAmount(v2[field]) === null ? 'NOT_COMPLETED' : UNEXPLAINED;
  }
  if (field === 'outstanding') {
    return same(
      v2.outstanding,
      Math.max(0, zero(v2.total) - src.receipts + (src.overCollected ?? 0)),
    )
      ? 'ERP_RECEIPTS_ONLY'
      : UNEXPLAINED;
  }
  if (field === 'profit') {
    if (!same(v2.profit, zero(v2.revenue) - zero(v2.cost))) return UNEXPLAINED;
    return same(v1.profit, zero(v1.revenue) - zero(v1.cost))
      ? 'FOLLOWS_REVENUE_AND_COST'
      : 'V1_PROFIT_NOT_REVENUE_MINUS_COST';
  }
  return resultCause(field, v2, v1, src);
}

/** Mỗi khoản V2 khác V1 kèm nguyên nhân; khoản bằng nhau không xuất hiện. */
export function classifyV1Differences(
  v2: MoneySet,
  v1: MoneySet,
  sources: V1DiffSources,
): Array<{ field: V1DiffField; cause: string }> {
  return V1_DIFF_FIELDS.filter((field) => !same(v2[field], v1[field])).map(
    (field) => ({ field, cause: cause(field, v2, v1, sources) }),
  );
}
