/** Hàm thuần về tháng, dạng chuỗi `YYYY-MM-DD`; tháng luôn viết bằng ngày 1. */
const parts = (day: string): [number, number] => [
  Number(day.slice(0, 4)),
  Number(day.slice(5, 7)),
];

export const monthOf = (day: string): string => `${day.slice(0, 7)}-01`;

export function addMonths(month: string, count: number): string {
  const [year, m] = parts(month);
  const index = year * 12 + (m - 1) + count;
  const y = Math.floor(index / 12);
  return `${y}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

export function lastDayOf(month: string): string {
  const [year, m] = parts(month);
  const day = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${month.slice(0, 7)}-${String(day).padStart(2, '0')}`;
}

/** Hôm nay theo giờ Việt Nam. */
export const vnToday = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    now,
  );

export const laterOf = (a: string, b: string): string => (a > b ? a : b);
