import { fetchWithRetry } from './fetch-with-retry.helper';

const res = (status: number) => ({ status }) as Response;

describe('fetchWithRetry', () => {
  const sleep = jest.fn(() => Promise.resolve());
  beforeEach(() => sleep.mockClear());

  it('trả ngay khi thành công hoặc lỗi 4xx (không thử lại)', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(res(404));
    const r = await fetchWithRetry('u', {}, { fetchImpl, sleep });
    expect(r.status).toBe(404);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('thử lại lỗi 5xx và lỗi mạng với backoff 1 s rồi 3 s', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(res(503))
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce(res(200));
    const r = await fetchWithRetry('u', {}, { fetchImpl, sleep });
    expect(r.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[1000], [3000]]);
  });

  it('hết lượt thử: trả response 5xx cuối, hoặc ném lỗi mạng cuối', async () => {
    const f5xx = jest.fn().mockResolvedValue(res(502));
    expect(
      (await fetchWithRetry('u', {}, { fetchImpl: f5xx, sleep })).status,
    ).toBe(502);
    expect(f5xx).toHaveBeenCalledTimes(3);
    const fErr = jest.fn().mockRejectedValue(new Error('timeout'));
    await expect(
      fetchWithRetry('u', {}, { fetchImpl: fErr, sleep, retries: 1 }),
    ).rejects.toThrow('timeout');
    expect(fErr).toHaveBeenCalledTimes(2);
  });

  it('gắn signal timeout cho mỗi lần gọi', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(res(200));
    await fetchWithRetry('u', { method: 'POST' }, { fetchImpl, sleep });
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ method: 'POST' });
    expect(fetchImpl.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});
