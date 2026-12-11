import { getVnDateTimeParts } from '@/common/utils/cron.util';

import {
  recentMonthsRange,
  type SyncDateRange,
} from './sync-range-chunks.helper';

/**
 * Lịch đồng bộ KGara tự động (giờ Asia/Ho_Chi_Minh, UTC+7), tách khỏi lịch cron hóa đơn
 * (`SYNC_HOURS` trong `cron.util.ts`). Mỗi 30 phút từ 08:00 đến 21:30 (28 mốc/ngày).
 */
export const KGARA_SYNC_START = { hour: 8, minute: 0 } as const;
export const KGARA_SYNC_LAST = { hour: 21, minute: 30 } as const;
export const KGARA_SYNC_INTERVAL_MIN = 30;
/** Lượt thường quét N tháng gần nhất tính từ ngày chạy (giờ VN). */
export const KGARA_WINDOW_MONTHS = 3;

const pad = (n: number) => String(n).padStart(2, '0');
const toMinutes = (h: number, m: number) => h * 60 + m;
const START_MIN = toMinutes(KGARA_SYNC_START.hour, KGARA_SYNC_START.minute);
const LAST_MIN = toMinutes(KGARA_SYNC_LAST.hour, KGARA_SYNC_LAST.minute);
/** Mốc cuối phủ tới hết khoảng 30 phút của nó (21:30 → 21:59). */
const WINDOW_END_MIN = LAST_MIN + KGARA_SYNC_INTERVAL_MIN - 1;

export interface KgaraSyncSlot {
  /** `YYYY-MM-DD_HHMM` theo giờ VN; mỗi mốc chỉ chạy một lần. */
  key: string;
  /** `HH:MM` của mốc. */
  label: string;
  hour: number;
  minute: number;
}

/** Trong khung 08:00–21:59 giờ VN. */
export function isWithinKgaraSyncWindow(date: Date = new Date()): boolean {
  const { hour, minute } = getVnDateTimeParts(date);
  const now = toMinutes(hour, minute);
  return now >= START_MIN && now <= WINDOW_END_MIN;
}

/** Mốc 30 phút chứa `date` (phút làm tròn xuống 00 hoặc 30), theo giờ VN. */
export function getKgaraSlot(date: Date = new Date()): KgaraSyncSlot {
  const { year, month, day, hour, minute } = getVnDateTimeParts(date);
  const slotMinute =
    Math.floor(minute / KGARA_SYNC_INTERVAL_MIN) * KGARA_SYNC_INTERVAL_MIN;
  return {
    key: `${year}-${month}-${day}_${pad(hour)}${pad(slotMinute)}`,
    label: `${pad(hour)}:${pad(slotMinute)}`,
    hour,
    minute: slotMinute,
  };
}

/** Mốc hiện tại là mốc cuối ngày (21:30), nơi chạy quét sâu. */
export function isLastKgaraSlot(date: Date = new Date()): boolean {
  if (!isWithinKgaraSyncWindow(date)) return false;
  const slot = getKgaraSlot(date);
  return toMinutes(slot.hour, slot.minute) === LAST_MIN;
}

/** Mốc kế tiếp (sau `date`), dùng cho log khởi động. Qua 21:30 thì là 08:00 hôm sau. */
export function getNextKgaraSlot(date: Date = new Date()): {
  label: string;
  daysAhead: 0 | 1;
} {
  const { hour, minute, second } = getVnDateTimeParts(date);
  const now = toMinutes(hour, minute) + (second > 0 ? 1 : 0);
  for (let m = START_MIN; m <= LAST_MIN; m += KGARA_SYNC_INTERVAL_MIN) {
    if (m >= now) {
      return {
        label: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`,
        daysAhead: 0,
      };
    }
  }
  return {
    label: `${pad(KGARA_SYNC_START.hour)}:${pad(KGARA_SYNC_START.minute)}`,
    daysAhead: 1,
  };
}

/** Tất cả mốc trong ngày, `HH:MM`. */
export function listKgaraSlotLabels(): string[] {
  const labels: string[] = [];
  for (let m = START_MIN; m <= LAST_MIN; m += KGARA_SYNC_INTERVAL_MIN) {
    labels.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
  }
  return labels;
}

/** Cửa sổ lượt thường: `KGARA_WINDOW_MONTHS` tháng gần nhất tính tới hôm nay (giờ VN). */
export function kgaraWindowRange(date: Date = new Date()): SyncDateRange {
  const { year, month, day } = getVnDateTimeParts(date);
  const today = `${year}-${month}-${day}`;
  return (
    recentMonthsRange(today, KGARA_WINDOW_MONTHS) ?? { from: today, to: today }
  );
}
