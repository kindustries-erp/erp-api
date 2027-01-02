/** Lịch công của một tháng. Hàm thuần; ngày là chuỗi `YYYY-MM-DD`, tháng là `YYYY-MM`. */
const pad = (n: number) => String(n).padStart(2, '0');

const split = (month: string): [number, number] => [
  Number(month.slice(0, 4)),
  Number(month.slice(5, 7)),
];

export function daysInMonth(month: string): number {
  const [year, m] = split(month);
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

export const dateOf = (month: string, day: number): string =>
  `${month.slice(0, 7)}-${pad(day)}`;

export const isSunday = (month: string, day: number): boolean => {
  const [year, m] = split(month);
  return new Date(Date.UTC(year, m - 1, day)).getUTCDay() === 0;
};

export function shiftMonth(month: string, count: number): string {
  const [year, m] = split(month);
  const date = new Date(Date.UTC(year, m - 1 + count, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

/** Công chuẩn theo lịch: số ngày thứ Hai đến thứ Bảy, gồm cả ngày lễ vì lễ vẫn hưởng lương. */
export function calendarWorkDays(month: string): number {
  let count = 0;
  for (let day = 1; day <= daysInMonth(month); day++) {
    if (!isSunday(month, day)) count++;
  }
  return count;
}

/** Tháng hiện tại theo giờ Việt Nam, `YYYY-MM`. */
export const vnMonth = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
    .format(now)
    .slice(0, 7);
