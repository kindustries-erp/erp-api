/** Việt Nam: UTC+7, không có giờ mùa hè. */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** 00:00 giờ VN của ngày chứa `date` (trả về mốc UTC tương ứng). */
export function startOfVnDay(date: Date): Date {
  const shifted = date.getTime() + VN_OFFSET_MS;
  return new Date(shifted - (shifted % DAY_MS) - VN_OFFSET_MS);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Giờ (0–23) theo giờ VN. */
export function vnHour(date: Date): number {
  return new Date(date.getTime() + VN_OFFSET_MS).getUTCHours();
}

/** Thứ trong tuần theo giờ VN (0 = Chủ nhật). */
export function vnWeekday(date: Date): number {
  return new Date(date.getTime() + VN_OFFSET_MS).getUTCDay();
}

/** `YYYY-MM-DD` theo giờ VN. */
export function vnDateKey(date: Date): string {
  return new Date(date.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** `HH:mm DD/MM/YYYY` theo giờ VN, để hiển thị trong thông báo. */
export function formatVnDateTime(date: Date): string {
  const d = new Date(date.getTime() + VN_OFFSET_MS).toISOString();
  return `${d.slice(11, 16)} ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
}

export interface SendWindow {
  sendHourFrom: number;
  sendHourTo: number;
  skipSunday: boolean;
}

/** `now` nằm trong khung giờ gửi (giờ VN, `[from, to)`) và không phải Chủ nhật khi bật bỏ qua. */
export function isWithinSendWindow(now: Date, window: SendWindow): boolean {
  if (window.skipSunday && vnWeekday(now) === 0) return false;
  const hour = vnHour(now);
  return hour >= window.sendHourFrom && hour < window.sendHourTo;
}

/** Thời điểm sớm nhất, không trước `from`, nằm trong khung giờ gửi. */
export function nextSendSlot(from: Date, window: SendWindow): Date {
  if (isWithinSendWindow(from, window)) return from;
  let day = startOfVnDay(from);
  if (vnHour(from) >= window.sendHourFrom) day = addDays(day, 1);
  for (let i = 0; i < 8; i += 1) {
    const slot = new Date(day.getTime() + window.sendHourFrom * HOUR_MS);
    if (!(window.skipSunday && vnWeekday(slot) === 0)) return slot;
    day = addDays(day, 1);
  }
  return new Date(day.getTime() + window.sendHourFrom * HOUR_MS);
}

/** Đầu khung giờ gửi của ngày kế tiếp (dùng cho lỗi ngoài giờ / hết quota ngày). */
export function nextDaySendSlot(now: Date, window: SendWindow): Date {
  const tomorrow = addDays(startOfVnDay(now), 1);
  return nextSendSlot(
    new Date(tomorrow.getTime() + window.sendHourFrom * HOUR_MS),
    window,
  );
}
