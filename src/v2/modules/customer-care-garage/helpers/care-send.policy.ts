import {
  decideZaloError,
  type ZaloAlertKind,
  type ZbsSendResult,
} from '@/v2/modules/zalo-oa';

import type { CareMessageStatus } from '../entities/customer-care.enums';
import { nextDaySendSlot, type SendWindow } from './care-time';

/** Lỗi kết nối chắc chắn chưa gửi: thử lại tối đa 3 lần, cách 30 phút (plan 4.6). */
export const CARE_MAX_NETWORK_ATTEMPTS = 3;
export const CARE_RETRY_DELAY_MS = 30 * 60 * 1000;

/**
 * Việc cần làm với tin sau một lần gọi Zalo.
 * - `update`: ghi trạng thái mới cho tin (và hẹn lại nếu `scheduledAt`).
 * - `stopBatch`: dừng các tin còn lại của lô (tin này giữ `PENDING`).
 * - `stopCampaign`: dừng chiến dịch của tin (vd hết hạn mức tháng).
 * - `stopAll`: OA bị chặn, dừng mọi chiến dịch.
 * - `optOut`: bật cờ không nhận tin cho SĐT.
 */
export interface SendOutcome {
  status: CareMessageStatus;
  scheduledAt?: Date;
  errorCode?: number | null;
  errorMessage?: string | null;
  stopBatch?: boolean;
  stopCampaign?: boolean;
  stopAll?: boolean;
  optOut?: boolean;
  /** Hẹn thử lại do lỗi kết nối / lỗi tạm thời (tính vào giới hạn số lần thử). */
  retry?: boolean;
  alert?: ZaloAlertKind | 'UNCERTAIN';
}

export function decideSendOutcome(
  result: ZbsSendResult,
  ctx: { attempts: number; now: Date; window: SendWindow },
): SendOutcome {
  switch (result.outcome) {
    case 'SENT':
      return { status: 'SENT', errorCode: null, errorMessage: null };
    case 'UNCERTAIN':
      // Không biết Zalo đã nhận chưa: không tự gửi lại, chờ webhook `user_received_message`.
      return { status: 'UNKNOWN', errorMessage: result.message };
    case 'NOT_SENT':
      if (result.reason === 'DEV_PHONE_NOT_ALLOWED') {
        return { status: 'SKIPPED_DEV', errorMessage: result.message };
      }
      if (result.reason === 'TOKEN_UNAVAILABLE') {
        return {
          status: 'PENDING',
          errorMessage: result.message,
          stopBatch: true,
          alert: 'TOKEN',
        };
      }
      return retryOrFail(ctx, null, result.message);
    case 'ZALO_ERROR':
      return fromZaloError(result.code, result.message, ctx);
  }
}

function retryOrFail(
  ctx: { attempts: number; now: Date },
  code: number | null,
  message: string,
): SendOutcome {
  if (ctx.attempts >= CARE_MAX_NETWORK_ATTEMPTS) {
    return { status: 'FAILED', errorCode: code, errorMessage: message };
  }
  return {
    status: 'PENDING',
    scheduledAt: new Date(ctx.now.getTime() + CARE_RETRY_DELAY_MS),
    retry: true,
    errorCode: code,
    errorMessage: message,
  };
}

function fromZaloError(
  code: number,
  message: string,
  ctx: { attempts: number; now: Date; window: SendWindow },
): SendOutcome {
  const base = { errorCode: code, errorMessage: message };
  const decision = decideZaloError(code);
  switch (decision.action) {
    case 'TOKEN_INVALID':
    case 'STOP_BATCH':
      return {
        ...base,
        status: 'PENDING',
        stopBatch: true,
        alert: decision.alert,
      };
    case 'STOP_ALL':
      return {
        ...base,
        status: 'PENDING',
        stopBatch: true,
        stopAll: true,
        alert: decision.alert,
      };
    case 'RESCHEDULE_NEXT_DAY':
      return {
        ...base,
        status: 'PENDING',
        scheduledAt: nextDaySendSlot(ctx.now, ctx.window),
      };
    case 'STOP_CAMPAIGN_MONTH':
      return {
        ...base,
        status: 'PENDING',
        stopBatch: true,
        stopCampaign: true,
      };
    case 'RETRY':
      return retryOrFail(ctx, code, message);
    case 'FAIL_OPT_OUT':
      return { ...base, status: 'FAILED', optOut: true };
    case 'FAIL':
      return { ...base, status: 'FAILED' };
  }
}
