import { Injectable, Logger } from '@nestjs/common';

import { normalizeVnPhone } from '@/v2/modules/garage-customers/helpers/garage-customer-phone';
import { ZaloHttpClient } from './zalo-http.client';
import { ZaloTokenService } from './zalo-token.service';

export const ZALO_USER_DETAIL_URL =
  'https://openapi.zalo.me/v3.0/oa/user/detail';

/**
 * Tra SĐT khách đã chia sẻ cho OA (`shared_info.phone`) từ Zalo user_id.
 * Dùng khi nhận `user_withdraw` (webhook chỉ có user_id). Không lưu dữ liệu Zalo nào khác (plan 4.5).
 */
@Injectable()
export class ZaloOaUserClient {
  private readonly logger = new Logger(ZaloOaUserClient.name);

  constructor(
    private readonly http: ZaloHttpClient,
    private readonly tokens: ZaloTokenService,
  ) {}

  /** SĐT dạng `84xxxxxxxxx`; không lấy được (chưa chia sẻ, lỗi) thì trả `null`. */
  async findSharedPhone(zaloUserId: string): Promise<string | null> {
    let token: string;
    try {
      token = await this.tokens.getAccessToken();
    } catch {
      return null;
    }
    const url = `${ZALO_USER_DETAIL_URL}?data=${encodeURIComponent(
      JSON.stringify({ user_id: zaloUserId }),
    )}`;
    const result = await this.http.request(url, {
      method: 'GET',
      headers: { access_token: token },
    });
    if (result.kind !== 'response') return null;
    const body = result.body as {
      error?: number;
      data?: { shared_info?: { phone?: string | number } };
    } | null;
    if (body?.error !== 0) {
      this.logger.warn(`Tra user Zalo lỗi: ${body?.error ?? result.status}`);
      return null;
    }
    const phone = body.data?.shared_info?.phone;
    return phone === undefined ? null : normalizeVnPhone(String(phone));
  }
}
