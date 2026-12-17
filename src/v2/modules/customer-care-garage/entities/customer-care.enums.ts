/** Chiến dịch chăm sóc khách garage (khóa của `customer_care_settings_garage`). */
export const CARE_CAMPAIGNS = [
  'THANKS_AFTER_SERVICE',
  'BIRTHDAY',
  'RECEPTION_RECEIVED',
] as const;
export type CareCampaign = (typeof CARE_CAMPAIGNS)[number];

/** Chiến dịch ghi trên tin: thêm `TEST` cho tin gửi thử. */
export type CareMessageCampaign = CareCampaign | 'TEST';

/**
 * Tin giao dịch: không tính vào giới hạn "tối đa N tin/SĐT/30 ngày" (chỉ chặn trùng theo phiếu và cờ
 * không nhận tin). Tin `TEST` cũng không tính.
 */
export const CARE_UNCOUNTED_CAMPAIGNS: readonly CareMessageCampaign[] = [
  'TEST',
  'RECEPTION_RECEIVED',
];

export const CARE_MESSAGE_STATUSES = [
  'PENDING',
  'SENDING',
  'SENT',
  'DELIVERED',
  'UNKNOWN',
  'FAILED',
  'SKIPPED_NO_CUSTOMER',
  'SKIPPED_INVALID_PHONE',
  'SKIPPED_DEDUPE',
  'SKIPPED_FREQUENCY',
  'SKIPPED_OPT_OUT',
  'SKIPPED_EXPIRED',
  'SKIPPED_DEV',
  'CANCELLED_STALE',
  'CANCELLED_DISABLED',
] as const;
export type CareMessageStatus = (typeof CARE_MESSAGE_STATUSES)[number];

/** Trạng thái được tính là "đã gửi hoặc có thể đã gửi" khi đếm tần suất (plan 4.8, quy tắc A). */
export const CARE_COUNTED_STATUSES: readonly CareMessageStatus[] = [
  'SENDING',
  'SENT',
  'DELIVERED',
  'UNKNOWN',
];

export const CARE_ANCHOR_SOURCES = [
  'RECEPTION_DELIVERED',
  'CASE_DELIVERED',
  'CASE_COMPLETED',
  'BIRTH_DATE',
  'RECEPTION_RECEIVED',
] as const;
export type CareAnchorSource = (typeof CARE_ANCHOR_SOURCES)[number];

export const CARE_FEEDBACK_HANDLING_STATUSES = [
  'NEW',
  'CONTACTED',
  'RESOLVED',
] as const;
export type CareFeedbackHandlingStatus =
  (typeof CARE_FEEDBACK_HANDLING_STATUSES)[number];

export const CARE_OPT_OUT_SOURCES = [
  'ZALO_WITHDRAW',
  'ZALO_BLOCK',
  'STAFF',
] as const;
export type CareOptOutSource = (typeof CARE_OPT_OUT_SOURCES)[number];
