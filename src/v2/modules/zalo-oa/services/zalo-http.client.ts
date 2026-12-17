import { Injectable } from '@nestjs/common';

export const ZALO_HTTP_TIMEOUT_MS = 15_000;

/**
 * Kết quả gọi HTTP tới Zalo.
 * - `response`: Zalo đã trả lời (có thể là lỗi nghiệp vụ trong body).
 * - `network` với `uncertain = false`: chưa kết nối được (DNS, từ chối kết nối) nên chắc chắn Zalo chưa nhận.
 * - `network` với `uncertain = true`: timeout hoặc đứt kết nối giữa chừng, không biết Zalo đã nhận chưa
 *   (tin gửi đi phải ghi `UNKNOWN`, không tự gửi lại; plan 4.6, 4.8 B).
 */
export type ZaloHttpResult =
  | { kind: 'response'; status: number; body: unknown }
  | { kind: 'network'; uncertain: boolean; message: string };

/** Mã lỗi chắc chắn chưa có request nào tới Zalo. */
const NOT_SENT_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

function errorCode(err: unknown): string | undefined {
  const cause = (err as { cause?: { code?: string } })?.cause;
  return cause?.code ?? (err as { code?: string })?.code;
}

export function classifyNetworkError(err: unknown): {
  uncertain: boolean;
  message: string;
} {
  const name = (err as { name?: string })?.name;
  const code = errorCode(err);
  const message = code ?? name ?? 'NETWORK_ERROR';
  if (name === 'TimeoutError' || name === 'AbortError') {
    return { uncertain: true, message: 'TIMEOUT' };
  }
  return { uncertain: !(code && NOT_SENT_CODES.has(code)), message };
}

/** Gọi HTTP tới Zalo. Không log URL có tham số hay header (chứa token). */
@Injectable()
export class ZaloHttpClient {
  async request(
    url: string,
    init: RequestInit,
    timeoutMs = ZALO_HTTP_TIMEOUT_MS,
  ): Promise<ZaloHttpResult> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      return { kind: 'network', ...classifyNetworkError(err) };
    }
    let body: unknown = null;
    try {
      const text = await response.text();
      body = text ? (JSON.parse(text) as unknown) : null;
    } catch {
      body = null;
    }
    return { kind: 'response', status: response.status, body };
  }
}
