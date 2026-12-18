export interface FetchRetryOptions {
  /** Số lần thử lại sau lần đầu. Mặc định 2. */
  retries?: number;
  /** Thời gian chờ trước mỗi lần thử lại (ms). Mặc định 1 s rồi 3 s. */
  delaysMs?: number[];
  /** Timeout mỗi lần gọi (ms). Mặc định 15 s. */
  timeoutMs?: number;
  /** Thay cho `setTimeout` khi test. */
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
}

const DEFAULT_DELAYS = [1000, 3000];
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** HTTP 429 và 5xx là lỗi tạm của cổng NCC. */
export const isRetryableStatus = (status: number) =>
  status === 429 || status >= 500;

/**
 * `fetch` có thử lại cho lỗi tạm: lỗi mạng, timeout, HTTP 429/5xx. Lỗi 4xx khác trả về ngay
 * để adapter tự phân loại. Hết lượt thử thì trả response cuối hoặc ném lỗi cuối.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  opts: FetchRetryOptions = {},
): Promise<Response> {
  const retries = opts.retries ?? 2;
  const delays = opts.delaysMs ?? DEFAULT_DELAYS;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const sleep = opts.sleep ?? sleepMs;
  const doFetch = opts.fetchImpl ?? fetch;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0)
      await sleep(delays[Math.min(attempt - 1, delays.length - 1)] ?? 0);
    try {
      const res = await doFetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!isRetryableStatus(res.status) || attempt === retries) return res;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
      if (attempt === retries) throw err;
    }
  }
  throw lastError;
}
