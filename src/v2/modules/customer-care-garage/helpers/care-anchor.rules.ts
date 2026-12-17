import type { CareAnchorSource } from '../entities/customer-care.enums';
import {
  addDays,
  nextSendSlot,
  type SendWindow,
  startOfVnDay,
} from './care-time';

/** Số ngày gửi bù sau ngày dự kiến khi job bị lỡ; quá N + 2 ngày thì không gửi (plan 4.1). */
export const CARE_CATCH_UP_DAYS = 2;

export interface AnchorInput {
  /** `vehicle_receptions_garage.delivered_at` của phiếu tiếp nhận đã giao xe gắn RO. */
  receptionDeliveredAt: Date | null;
  caseDeliveredAt: Date | null;
  caseCompletedAt: Date | null;
}

export interface Anchor {
  anchorAt: Date;
  anchorSource: CareAnchorSource;
}

/** Mốc giao xe theo D1: phiếu tiếp nhận đã giao → `delivered_at` của RO → `completed_at`. */
export function resolveAnchor(input: AnchorInput): Anchor | null {
  if (input.receptionDeliveredAt) {
    return {
      anchorAt: input.receptionDeliveredAt,
      anchorSource: 'RECEPTION_DELIVERED',
    };
  }
  if (input.caseDeliveredAt) {
    return { anchorAt: input.caseDeliveredAt, anchorSource: 'CASE_DELIVERED' };
  }
  if (input.caseCompletedAt) {
    return { anchorAt: input.caseCompletedAt, anchorSource: 'CASE_COMPLETED' };
  }
  return null;
}

/** Ngày dự kiến gửi (00:00 giờ VN) = ngày của mốc + N. */
export function dueDay(anchorAt: Date, delayDays: number): Date {
  return addDays(startOfVnDay(anchorAt), delayDays);
}

/** Hết hạn gửi: hết ngày (mốc + N + 2) giờ VN. */
export function expiresAt(anchorAt: Date, delayDays: number): Date {
  return addDays(dueDay(anchorAt, delayDays), CARE_CATCH_UP_DAYS + 1);
}

/** Thời điểm gửi dự kiến: ngày (mốc + N) trong khung giờ gửi, không sớm hơn `now`. */
export function scheduleThanks(
  anchorAt: Date,
  delayDays: number,
  window: SendWindow,
  now: Date,
): Date {
  const due = new Date(
    dueDay(anchorAt, delayDays).getTime() +
      window.sendHourFrom * 60 * 60 * 1000,
  );
  return nextSendSlot(due > now ? due : now, window);
}

/**
 * Khoảng mốc giao xe đến hạn xếp tin hôm nay: ngày của mốc trong [hôm nay − N − 2, hôm nay − N] (giờ VN),
 * và không sớm hơn `activeFrom`. Trả về `[from, to)`.
 */
export function thanksAnchorRange(
  now: Date,
  delayDays: number,
  activeFrom: Date | null,
): { from: Date; to: Date } {
  const today = startOfVnDay(now);
  const windowFrom = addDays(today, -delayDays - CARE_CATCH_UP_DAYS);
  const to = addDays(today, -delayDays + 1);
  const from = activeFrom && activeFrom > windowFrom ? activeFrom : windowFrom;
  return { from, to };
}

/** Mốc sớm nhất được phép cho `active_from`: không lùi quá N + 2 ngày so với `now` (plan 4.1). */
export function earliestActiveFrom(now: Date, delayDays: number): Date {
  return addDays(startOfVnDay(now), -delayDays - CARE_CATCH_UP_DAYS);
}
