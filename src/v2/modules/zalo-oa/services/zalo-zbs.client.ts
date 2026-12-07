import { Injectable } from '@nestjs/common';

import { decideZaloError } from '../helpers/zalo-error.policy';
import { ZaloHttpClient, type ZaloHttpResult } from './zalo-http.client';
import {
  ZaloTokenService,
  ZaloTokenUnavailableError,
} from './zalo-token.service';

export const ZBS_TEMPLATE_URL =
  'https://business.openapi.zalo.me/message/template';

export interface ZbsSendInput {
  /** `84xxxxxxxxx`. */
  phone: string;
  templateId: string;
  templateData: Record<string, string>;
  /** Tối đa 48 ký tự, không ký tự đặc biệt. */
  trackingId: string;
}

/**
 * Kết quả gửi tin ZBS theo SĐT.
 * - `SENT`: Zalo nhận tin.
 * - `ZALO_ERROR`: Zalo từ chối (chắc chắn chưa gửi), xử lý theo `decideZaloError(code)`.
 * - `NOT_SENT`: chưa gọi được Zalo (lỗi kết nối, token không dùng được, SĐT ngoài danh sách dev).
 * - `UNCERTAIN`: timeout / đứt kết nối giữa chừng, không biết Zalo đã nhận chưa.
 */
export type ZbsSendResult =
  | {
      outcome: 'SENT';
      msgId: string;
      sentAt: Date;
      remainingQuota: number | null;
    }
  | { outcome: 'ZALO_ERROR'; code: number; message: string }
  | {
      outcome: 'NOT_SENT';
      reason: 'NETWORK' | 'TOKEN_UNAVAILABLE' | 'DEV_PHONE_NOT_ALLOWED';
      message: string;
    }
  | { outcome: 'UNCERTAIN'; message: string };

interface ZbsResponseBody {
  error?: number;
  message?: string;
  data?: {
    msg_id?: string;
    sent_time?: string;
    quota?: { remainingQuota?: string };
  };
}

/**
 * Gửi tin Template qua SĐT (ZBS). Chế độ `development` gửi kèm `mode: development` và chỉ tới SĐT
 * trong `ZALO_DEV_ALLOWED_PHONES` (Zalo chỉ cho gửi tới quản trị viên OA/app).
 * Gặp lỗi token thì refresh một lần rồi gửi lại (an toàn vì Zalo đã từ chối, tin chưa gửi).
 */
@Injectable()
export class ZaloZbsClient {
  constructor(
    private readonly http: ZaloHttpClient,
    private readonly tokens: ZaloTokenService,
  ) {}

  get sendMode() {
    return this.tokens.config.sendMode;
  }

  isPhoneAllowedInDev(phone: string): boolean {
    return this.tokens.config.devAllowedPhones.includes(phone);
  }

  async sendTemplate(input: ZbsSendInput): Promise<ZbsSendResult> {
    const dev = this.sendMode === 'development';
    if (dev && !this.isPhoneAllowedInDev(input.phone)) {
      return {
        outcome: 'NOT_SENT',
        reason: 'DEV_PHONE_NOT_ALLOWED',
        message: 'SĐT không thuộc ZALO_DEV_ALLOWED_PHONES',
      };
    }
    const first = await this.post(input, dev);
    if (
      first.outcome === 'ZALO_ERROR' &&
      decideZaloError(first.code).action === 'TOKEN_INVALID'
    ) {
      // Refresh bị Zalo từ chối thì token service tự đánh dấu hỏng; lỗi mạng thì để lần sau thử lại.
      if (await this.tokens.refresh()) return this.post(input, dev);
    }
    return first;
  }

  private async post(
    input: ZbsSendInput,
    dev: boolean,
  ): Promise<ZbsSendResult> {
    let token: string;
    try {
      token = await this.tokens.getAccessToken();
    } catch (err) {
      if (err instanceof ZaloTokenUnavailableError) {
        return {
          outcome: 'NOT_SENT',
          reason: 'TOKEN_UNAVAILABLE',
          message: err.status,
        };
      }
      throw err;
    }
    const result = await this.http.request(ZBS_TEMPLATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', access_token: token },
      body: JSON.stringify({
        ...(dev ? { mode: 'development' } : {}),
        phone: input.phone,
        template_id: input.templateId,
        template_data: input.templateData,
        tracking_id: input.trackingId,
      }),
    });
    return toSendResult(result);
  }
}

export function toSendResult(result: ZaloHttpResult): ZbsSendResult {
  if (result.kind === 'network') {
    return result.uncertain
      ? { outcome: 'UNCERTAIN', message: result.message }
      : { outcome: 'NOT_SENT', reason: 'NETWORK', message: result.message };
  }
  const body = result.body as ZbsResponseBody | null;
  if (body && typeof body.error === 'number') {
    if (body.error === 0 && body.data?.msg_id) {
      const sentMs = Number(body.data.sent_time);
      const remaining = Number(body.data.quota?.remainingQuota);
      return {
        outcome: 'SENT',
        msgId: body.data.msg_id,
        sentAt: Number.isFinite(sentMs) ? new Date(sentMs) : new Date(),
        remainingQuota: Number.isFinite(remaining) ? remaining : null,
      };
    }
    if (body.error !== 0) {
      return {
        outcome: 'ZALO_ERROR',
        code: body.error,
        message: String(body.message ?? '').slice(0, 500),
      };
    }
  }
  // Có phản hồi nhưng không đọc được kết quả (vd 5xx không có body): không chắc đã gửi.
  return { outcome: 'UNCERTAIN', message: `HTTP_${result.status}` };
}
