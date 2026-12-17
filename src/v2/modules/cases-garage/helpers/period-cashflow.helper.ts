import type {
  PeriodCashflowCategory,
  PeriodCashflowTotals,
} from '../dto/period-report.types';

/**
 * Nhóm dòng tiền của phiếu thu chi xưởng, cùng luật V1 (`garage-ledger-classifier.ts`).
 * `null`: phiếu đã hủy hoặc trạng thái lạ, không vào tổng nào.
 */
export function classifyVoucher(
  type: string,
  paymentStatus: string | null,
): PeriodCashflowCategory | null {
  if (paymentStatus === 'CANCELLED') return null;
  if (type === 'RECEIPT') {
    return paymentStatus === 'EXPECTED' ? 'EXPECTED_IN' : 'ACTUAL_IN';
  }
  if (type === 'PAYMENT') {
    if (paymentStatus === 'PENDING' || paymentStatus === 'APPROVED') {
      return 'PLANNED_OUT';
    }
    if (paymentStatus === 'PAID' || !paymentStatus) return 'ACTUAL_OUT';
  }
  return null;
}

/** Cộng tiền theo nhóm dòng tiền. */
export function summarizeCashflow(
  rows: { category: PeriodCashflowCategory; amount: number }[],
): PeriodCashflowTotals {
  const t: Record<PeriodCashflowCategory, number> = {
    ACTUAL_IN: 0,
    EXPECTED_IN: 0,
    ACTUAL_OUT: 0,
    PLANNED_OUT: 0,
  };
  for (const row of rows) t[row.category] += row.amount;
  return {
    actualIn: t.ACTUAL_IN,
    expectedIn: t.EXPECTED_IN,
    actualOut: t.ACTUAL_OUT,
    plannedOut: t.PLANNED_OUT,
    net: t.ACTUAL_IN - t.ACTUAL_OUT,
  };
}

const DAY_MS = 86_400_000;
const toMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Kỳ trọn tháng (ngày 1 đến cuối tháng, có thể nhiều tháng): các tháng liền trước theo lịch. */
function previousCalendarRange(from: string, to: string) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  const lastOfTo = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  if (fd !== 1 || Number(to.slice(8, 10)) !== lastOfTo) return undefined;
  const months = (ty - fy) * 12 + (tm - fm) + 1;
  return {
    from: toDay(Date.UTC(fy, fm - 1 - months, 1)),
    to: toDay(toMs(from) - DAY_MS),
  };
}

/**
 * Kỳ liền trước để so sánh ±% (cùng luật V1 `previousPeriodRange`): kỳ trọn tháng so với các tháng
 * liền trước, còn lại là khoảng cùng độ dài ngay trước `from`. `undefined` khi thiếu kỳ hoặc kỳ trước
 * bắt đầu trước `baseline`.
 */
export function previousPeriodRange(
  from: string | undefined,
  to: string | undefined,
  baseline: string,
): { from: string; to: string } | undefined {
  if (!from || !to) return undefined;
  const [f, t] = [from.slice(0, 10), to.slice(0, 10)];
  const days = Math.round((toMs(t) - toMs(f)) / DAY_MS) + 1;
  if (!(days > 0)) return undefined;
  const range = previousCalendarRange(f, t) ?? {
    from: toDay(toMs(f) - days * DAY_MS),
    to: toDay(toMs(f) - DAY_MS),
  };
  return range.from < baseline ? undefined : range;
}
