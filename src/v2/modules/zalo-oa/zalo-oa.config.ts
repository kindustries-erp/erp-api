import { normalizeVnPhone } from '@/v2/modules/garage-customers/helpers/garage-customer-phone';

export type ZaloSendMode = 'development' | 'production';

/**
 * Cấu hình Zalo OA đọc từ env (plan zalo-customer-care-garage, mục 7, 7.1).
 * Token chỉ nằm trong env và RAM (D10): không lưu DB, không log, không trả qua API.
 */
export interface ZaloOaConfig {
  appId: string;
  appSecret: string;
  oaId: string;
  oaSecretKey: string;
  accessToken: string;
  refreshToken: string;
  /** Mặc định `development`: chỉ gửi tới SĐT trong `devAllowedPhones` (an toàn khi thiếu cấu hình). */
  sendMode: ZaloSendMode;
  /** SĐT dạng `84xxxxxxxxx` được phép nhận tin ở chế độ development và tin gửi thử. */
  devAllowedPhones: string[];
}

export const ZALO_ENV_KEYS = [
  'ZALO_APP_ID',
  'ZALO_APP_SECRET',
  'ZALO_OA_ID',
  'ZALO_OA_SECRET_KEY',
  'ZALO_ACCESS_TOKEN',
  'ZALO_REFRESH_TOKEN',
  'ZALO_SEND_MODE',
  'ZALO_DEV_ALLOWED_PHONES',
] as const;

type EnvReader = (key: string) => string | undefined;

export function readZaloOaConfig(read: EnvReader): ZaloOaConfig {
  const get = (key: string) => (read(key) ?? '').trim();
  const devAllowedPhones = get('ZALO_DEV_ALLOWED_PHONES')
    .split(/[,;\s]+/)
    .map((raw) => normalizeVnPhone(raw))
    .filter((phone): phone is string => phone !== null);
  return {
    appId: get('ZALO_APP_ID'),
    appSecret: get('ZALO_APP_SECRET'),
    oaId: get('ZALO_OA_ID'),
    oaSecretKey: get('ZALO_OA_SECRET_KEY'),
    accessToken: get('ZALO_ACCESS_TOKEN'),
    refreshToken: get('ZALO_REFRESH_TOKEN'),
    sendMode:
      get('ZALO_SEND_MODE').toLowerCase() === 'production'
        ? 'production'
        : 'development',
    devAllowedPhones: [...new Set(devAllowedPhones)],
  };
}

/** Đủ cấu hình để gọi API gửi tin và refresh token. */
export function isZaloSendConfigured(config: ZaloOaConfig): boolean {
  return Boolean(
    config.appId &&
    config.appSecret &&
    (config.accessToken || config.refreshToken),
  );
}

/** Đủ cấu hình để kiểm chữ ký webhook. */
export function isZaloWebhookConfigured(config: ZaloOaConfig): boolean {
  return Boolean(config.appId && config.oaSecretKey);
}
