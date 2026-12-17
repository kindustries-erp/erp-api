import { classifyNetworkError } from './zalo-http.client';

describe('classifyNetworkError', () => {
  it('timeout là không chắc đã gửi', () => {
    const err = Object.assign(new Error('t'), { name: 'TimeoutError' });
    expect(classifyNetworkError(err)).toEqual({
      uncertain: true,
      message: 'TIMEOUT',
    });
  });

  it('lỗi DNS / từ chối kết nối là chắc chắn chưa gửi', () => {
    const err = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'ECONNREFUSED' },
    });
    expect(classifyNetworkError(err)).toEqual({
      uncertain: false,
      message: 'ECONNREFUSED',
    });
  });

  it('đứt kết nối giữa chừng là không chắc đã gửi', () => {
    const err = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'ECONNRESET' },
    });
    expect(classifyNetworkError(err).uncertain).toBe(true);
  });
});
