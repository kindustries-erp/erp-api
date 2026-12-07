import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  isZaloSendConfigured,
  readZaloOaConfig,
  type ZaloOaConfig,
} from '../zalo-oa.config';
import { ZaloHttpClient } from './zalo-http.client';

export const ZALO_OAUTH_URL = 'https://oauth.zaloapp.com/v4/oa/access_token';
/** Access token sống 25h; lúc khởi động chưa biết đã dùng bao lâu nên coi như mới cấp (plan 7.1). */
export const ZALO_ACCESS_TOKEN_TTL_MS = 25 * 60 * 60 * 1000;
/** Refresh trước hạn 1 giờ. */
export const ZALO_REFRESH_BEFORE_MS = 60 * 60 * 1000;

export type ZaloConnectionStatus = 'OK' | 'TOKEN_INVALID' | 'NOT_CONFIGURED';

/** Trạng thái kết nối trả cho admin. Không chứa token. */
export interface ZaloConnectionInfo {
  status: ZaloConnectionStatus;
  sendMode: ZaloOaConfig['sendMode'];
  expiresAt: Date | null;
  lastRefreshAt: Date | null;
  lastError: string | null;
  invalidSince: Date | null;
}

export class ZaloTokenUnavailableError extends Error {
  constructor(readonly status: ZaloConnectionStatus) {
    super(`Zalo token không dùng được (${status})`);
  }
}

/**
 * Giữ access/refresh token trong RAM (D10): đọc từ env lúc khởi động, refresh trước hạn, một luồng.
 * Refresh token chỉ dùng được một lần, nên API chỉ chạy một bản (plan 7.1).
 */
@Injectable()
export class ZaloTokenService {
  private readonly logger = new Logger(ZaloTokenService.name);
  readonly config: ZaloOaConfig;
  private accessToken: string;
  private refreshToken: string;
  private expiresAt: Date | null;
  private lastRefreshAt: Date | null = null;
  private lastError: string | null = null;
  private invalidSince: Date | null = null;
  private refreshing: Promise<boolean> | null = null;

  constructor(
    configService: ConfigService,
    private readonly http: ZaloHttpClient,
  ) {
    this.config = readZaloOaConfig((key) => configService.get<string>(key));
    this.accessToken = this.config.accessToken;
    this.refreshToken = this.config.refreshToken;
    this.expiresAt = this.accessToken
      ? new Date(Date.now() + ZALO_ACCESS_TOKEN_TTL_MS)
      : null;
  }

  get status(): ZaloConnectionStatus {
    if (!isZaloSendConfigured(this.config)) return 'NOT_CONFIGURED';
    return this.invalidSince ? 'TOKEN_INVALID' : 'OK';
  }

  getConnectionInfo(): ZaloConnectionInfo {
    return {
      status: this.status,
      sendMode: this.config.sendMode,
      expiresAt: this.expiresAt,
      lastRefreshAt: this.lastRefreshAt,
      lastError: this.lastError,
      invalidSince: this.invalidSince,
    };
  }

  /** Access token hiện tại; chưa có thì refresh. Token hỏng hoặc thiếu cấu hình thì ném lỗi. */
  async getAccessToken(): Promise<string> {
    if (this.status !== 'OK') throw new ZaloTokenUnavailableError(this.status);
    if (!this.accessToken && !(await this.refresh())) {
      throw new ZaloTokenUnavailableError(this.status);
    }
    return this.accessToken;
  }

  shouldRefresh(now = new Date()): boolean {
    if (this.status !== 'OK') return false;
    if (!this.accessToken || !this.expiresAt) return true;
    return this.expiresAt.getTime() - now.getTime() <= ZALO_REFRESH_BEFORE_MS;
  }

  /** Đánh dấu token hỏng khi Zalo trả lỗi token và refresh không cứu được. */
  markInvalid(reason: string): void {
    this.lastError = reason;
    this.invalidSince ??= new Date();
    this.logger.error(`Zalo token không dùng được: ${reason}`);
  }

  /** Refresh một luồng; các lời gọi đồng thời dùng chung một kết quả. */
  refresh(): Promise<boolean> {
    if (!isZaloSendConfigured(this.config)) return Promise.resolve(false);
    if (!this.refreshToken) {
      this.markInvalid('NO_REFRESH_TOKEN');
      return Promise.resolve(false);
    }
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<boolean> {
    const form = new URLSearchParams({
      refresh_token: this.refreshToken,
      app_id: this.config.appId,
      grant_type: 'refresh_token',
    });
    const result = await this.http.request(ZALO_OAUTH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        secret_key: this.config.appSecret,
      },
      body: form.toString(),
    });
    if (result.kind === 'network') {
      // Lỗi mạng: refresh token có thể chưa bị dùng; giữ trạng thái, lần sau thử lại.
      this.lastError = `REFRESH_NETWORK_${result.message}`;
      this.logger.warn(`Refresh token Zalo lỗi mạng: ${result.message}`);
      return false;
    }
    const body = (result.body ?? {}) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: string | number;
      error?: number;
      error_name?: string;
    };
    if (!body.access_token || !body.refresh_token) {
      this.markInvalid(
        `REFRESH_FAILED_${body.error ?? result.status}${body.error_name ? `_${body.error_name}` : ''}`,
      );
      return false;
    }
    const ttlSeconds = Number(body.expires_in);
    this.accessToken = body.access_token;
    this.refreshToken = body.refresh_token;
    this.expiresAt = new Date(
      Date.now() +
        (Number.isFinite(ttlSeconds) && ttlSeconds > 0
          ? ttlSeconds * 1000
          : ZALO_ACCESS_TOKEN_TTL_MS),
    );
    this.lastRefreshAt = new Date();
    this.lastError = null;
    this.invalidSince = null;
    this.logger.log('Đã refresh token Zalo (giữ trong RAM).');
    return true;
  }
}
