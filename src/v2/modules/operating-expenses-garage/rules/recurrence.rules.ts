/**
 * Kế hoạch lặp tháng của opex garage V2, cùng logic `GarageOpexService.applyRecurring` (V1):
 * - `this`: chỉ sửa dòng hiện tại.
 * - `this_and_future`: sửa dòng hiện tại và trải các tháng từ kỳ kế tiếp đến kỳ hạn (gồm cả kỳ hạn).
 * Kỳ hạn lấy theo thứ tự: tham số gọi → hạn đã lưu trên dòng → mặc định cùng tháng năm sau (+12 tháng).
 * Mỗi tháng trong kế hoạch: nếu đã có dòng cùng kỳ và cùng `categoryKey` thì cập nhật, chưa có thì tạo.
 */
export type RecurrenceScope = 'this' | 'this_and_future';

export interface Period {
  year: number;
  month: number;
}

export interface RecurrenceAnchorRow {
  id: string;
  periodYear: number;
  periodMonth: number;
  recurrenceUntilYear?: number | null;
  recurrenceUntilMonth?: number | null;
  recurrenceAnchorId?: string | null;
}

export interface RecurrenceUntil {
  untilYear?: number | null;
  untilMonth?: number | null;
}

export function periodIndex(p: Period): number {
  return p.year * 12 + (p.month - 1);
}

export function nextPeriod(p: Period): Period {
  return p.month >= 12
    ? { year: p.year + 1, month: 1 }
    : { year: p.year, month: p.month + 1 };
}

/** Ngày 1 của kỳ, dạng `YYYY-MM-01` (cột `period_start`). */
export function periodStartOf(p: Period): string {
  return `${p.year}-${String(p.month).padStart(2, '0')}-01`;
}

/** Kỳ hạn cuối của chuỗi lặp, theo thứ tự ưu tiên ở đầu file. */
export function resolveRecurrenceEnd(
  row: RecurrenceAnchorRow,
  until: RecurrenceUntil = {},
): Period {
  const year = Number(until.untilYear) || Number(row.recurrenceUntilYear);
  const month = Number(until.untilMonth) || Number(row.recurrenceUntilMonth);
  return {
    year: year || Number(row.periodYear) + 1,
    month: month || Number(row.periodMonth),
  };
}

/** Các kỳ sau dòng hiện tại cần trải (không gồm kỳ của dòng). Rỗng khi scope `this` hoặc hạn ≤ kỳ hiện tại. */
export function planRecurrencePeriods(
  row: RecurrenceAnchorRow,
  scope: RecurrenceScope,
  until: RecurrenceUntil = {},
): Period[] {
  if (scope === 'this') return [];
  const end = periodIndex(resolveRecurrenceEnd(row, until));
  const periods: Period[] = [];
  let cur = nextPeriod({
    year: Number(row.periodYear),
    month: Number(row.periodMonth),
  });
  while (periodIndex(cur) <= end) {
    periods.push(cur);
    cur = nextPeriod(cur);
  }
  return periods;
}

/** Id neo của chuỗi lặp: neo sẵn có, nếu chưa có thì chính dòng hiện tại. */
export function resolveAnchorId(row: RecurrenceAnchorRow): string {
  return row.recurrenceAnchorId || row.id;
}
