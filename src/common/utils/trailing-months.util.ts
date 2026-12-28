export const OVERVIEW_MONTHS = 12;

/** Các tháng `YYYY-MM` liên tiếp, kết thúc ở tháng của `dateTo` (`YYYY-MM-DD`), cũ trước mới sau. */
export function trailingMonths(
  dateTo: string,
  count = OVERVIEW_MONTHS,
): string[] {
  const [year, month] = dateTo.split('-').map(Number);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(year, month - count + i, 1)).toISOString().slice(0, 7),
  );
}
