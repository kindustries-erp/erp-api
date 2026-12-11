/**
 * Cách xử lý mã lỗi ZBS gửi theo SĐT (plan zalo-customer-care-garage, mục 4.6).
 * - `TOKEN_INVALID`: thử refresh token; vẫn lỗi thì dừng lô, tin giữ `PENDING`, báo admin.
 * - `STOP_BATCH`: lỗi cấu hình / số dư / quyền của OA: dừng lô, tin giữ `PENDING`, báo admin.
 * - `STOP_ALL`: OA bị chặn do vi phạm: dừng mọi chiến dịch, báo admin.
 * - `RESCHEDULE_NEXT_DAY`: ngoài giờ cho phép, hết quota ngày: hẹn 8h hôm sau.
 * - `STOP_CAMPAIGN_MONTH`: hết hạn mức hậu mãi tháng (Tag 3, GĐ2).
 * - `RETRY`: Zalo trả lỗi tạm thời, chắc chắn chưa gửi: thử lại sau.
 * - `FAIL`: lỗi của riêng tin này (SĐT sai, không dùng Zalo, dữ liệu tham số quá dài...).
 * - `FAIL_OPT_OUT`: khách từ chối nhận / chặn OA: `FAILED` và bật cờ không nhận tin.
 */
export type ZaloErrorAction =
  | 'TOKEN_INVALID'
  | 'STOP_BATCH'
  | 'STOP_ALL'
  | 'RESCHEDULE_NEXT_DAY'
  | 'STOP_CAMPAIGN_MONTH'
  | 'RETRY'
  | 'FAIL'
  | 'FAIL_OPT_OUT';

/** Loại cảnh báo gửi admin khi dừng lô. */
export type ZaloAlertKind =
  | 'TOKEN'
  | 'BALANCE'
  | 'OA_BLOCKED'
  | 'CONFIG'
  | 'TEMPLATE';

export interface ZaloErrorDecision {
  action: ZaloErrorAction;
  alert?: ZaloAlertKind;
}

const TOKEN = [-124, -1241];
const BALANCE = [-115, -126, -137];
const OA_BLOCKED = [-1351];
const CONFIG = [-101, -103, -104, -120, -125, -135, -136, -138, -1381, -145];
/** Template chưa duyệt / không có quyền / dữ liệu template sai cấu trúc: lỗi chung cho mọi tin. */
const TEMPLATE = [-109, -111, -112, -117, -122, -127, -131, -132, -1122];
const RESCHEDULE = [-133, -144, -147, -1471, -1472];
const MONTH_QUOTA = [-1441];
const RETRY = [-100];
const FAIL_OPT_OUT = [-139, -141];

export function decideZaloError(code: number): ZaloErrorDecision {
  if (TOKEN.includes(code)) return { action: 'TOKEN_INVALID', alert: 'TOKEN' };
  if (BALANCE.includes(code)) return { action: 'STOP_BATCH', alert: 'BALANCE' };
  if (OA_BLOCKED.includes(code))
    return { action: 'STOP_ALL', alert: 'OA_BLOCKED' };
  if (CONFIG.includes(code)) return { action: 'STOP_BATCH', alert: 'CONFIG' };
  if (TEMPLATE.includes(code))
    return { action: 'STOP_BATCH', alert: 'TEMPLATE' };
  if (RESCHEDULE.includes(code)) return { action: 'RESCHEDULE_NEXT_DAY' };
  if (MONTH_QUOTA.includes(code)) return { action: 'STOP_CAMPAIGN_MONTH' };
  if (RETRY.includes(code)) return { action: 'RETRY' };
  if (FAIL_OPT_OUT.includes(code)) return { action: 'FAIL_OPT_OUT' };
  // -108, -118, -140, -110, -1121, -1124, -116 và mã chưa biết: lỗi của riêng tin này.
  return { action: 'FAIL' };
}
