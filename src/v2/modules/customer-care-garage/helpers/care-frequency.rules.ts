/**
 * Chống gửi quá nhiều (D14, plan 4.8).
 * - A: tổng tin mọi chiến dịch (trừ `TEST`) cho 1 SĐT trong 30 ngày, đếm tin `SENDING`/`SENT`/`DELIVERED`/`UNKNOWN`.
 * - E: mỗi SĐT tối đa 1 tin của cùng chiến dịch trong `dedupe_days` ngày.
 */
export const CARE_FREQUENCY_WINDOW_DAYS = 30;

export interface FrequencyInput {
  /** Số tin đã tính của SĐT trong 30 ngày (không gồm tin đang xét). */
  sentLast30d: number;
  maxPer30d: number;
  /** Số tin cùng chiến dịch của SĐT trong `dedupe_days` ngày (không gồm tin đang xét). */
  sameCampaignWithinDedupe: number;
}

export type FrequencyDecision = 'OK' | 'SKIPPED_FREQUENCY' | 'SKIPPED_DEDUPE';

export function decideFrequency(input: FrequencyInput): FrequencyDecision {
  if (input.sameCampaignWithinDedupe > 0) return 'SKIPPED_DEDUPE';
  if (input.sentLast30d >= input.maxPer30d) return 'SKIPPED_FREQUENCY';
  return 'OK';
}
