import { createHash, timingSafeEqual } from 'crypto';

/**
 * Chữ ký webhook Zalo: header `X-ZEvent-Signature` = `mac=` + sha256(appId + rawBody + timestamp + oaSecretKey),
 * với `timestamp` lấy từ chính body. Phải tính trên body thô (chưa parse lại JSON).
 */
export function computeZaloSignature(
  appId: string,
  rawBody: string,
  timestamp: string,
  oaSecretKey: string,
): string {
  return createHash('sha256')
    .update(`${appId}${rawBody}${timestamp}${oaSecretKey}`)
    .digest('hex');
}

/** Bỏ tiền tố `mac=` (có hoặc không khoảng trắng), chữ thường. */
export function parseZaloSignatureHeader(
  header: string | string[] | undefined,
): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const mac = value
    .trim()
    .replace(/^mac\s*=\s*/i, '')
    .toLowerCase();
  return /^[0-9a-f]{64}$/.test(mac) ? mac : null;
}

export interface VerifyZaloSignatureInput {
  appId: string;
  oaSecretKey: string;
  rawBody: string;
  timestamp: string | null | undefined;
  header: string | string[] | undefined;
}

/** So sánh thời gian hằng; thiếu cấu hình, thiếu header hoặc timestamp thì trả `false`. */
export function verifyZaloSignature(input: VerifyZaloSignatureInput): boolean {
  const mac = parseZaloSignatureHeader(input.header);
  if (!mac || !input.appId || !input.oaSecretKey || !input.timestamp) {
    return false;
  }
  const expected = computeZaloSignature(
    input.appId,
    input.rawBody,
    input.timestamp,
    input.oaSecretKey,
  );
  return timingSafeEqual(Buffer.from(mac, 'hex'), Buffer.from(expected, 'hex'));
}
