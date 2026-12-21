import { hashRequest } from './request-hash.helper';

describe('hashRequest', () => {
  it('không phụ thuộc thứ tự trường, kể cả object lồng', () => {
    expect(hashRequest({ a: 1, b: { c: 2, d: [1, 2] } })).toBe(
      hashRequest({ b: { d: [1, 2], c: 2 }, a: 1 }),
    );
    expect(hashRequest({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });

  it('khác giá trị hoặc khác thứ tự mảng thì khác dấu', () => {
    expect(hashRequest({ a: 1 })).not.toBe(hashRequest({ a: 2 }));
    expect(hashRequest([1, 2])).not.toBe(hashRequest([2, 1]));
  });

  it('trường undefined coi như không gửi; payload rỗng vẫn có dấu', () => {
    expect(hashRequest({ a: 1, b: undefined })).toBe(hashRequest({ a: 1 }));
    expect(hashRequest(undefined)).toBe(hashRequest(null));
  });
});
