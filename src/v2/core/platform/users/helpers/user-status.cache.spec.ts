import { UserStatusCache } from './user-status.cache';

describe('UserStatusCache', () => {
  it('trả trạng thái đã lưu trong thời hạn, hết hạn thì trả undefined', () => {
    let now = 1_000;
    const cache = new UserStatusCache(30_000, () => now);
    cache.set('u1', 'ACTIVE');
    expect(cache.get('u1')).toBe('ACTIVE');
    now += 29_999;
    expect(cache.get('u1')).toBe('ACTIVE');
    now += 1;
    expect(cache.get('u1')).toBeUndefined();
  });

  it('lưu được kết quả không tìm thấy (null) và phân biệt với chưa có', () => {
    const cache = new UserStatusCache();
    expect(cache.get('u2')).toBeUndefined();
    cache.set('u2', null);
    expect(cache.get('u2')).toBeNull();
  });

  it('invalidate xóa mục để lần sau đọc lại DB', () => {
    const cache = new UserStatusCache();
    cache.set('u3', 'ACTIVE');
    cache.invalidate('u3');
    expect(cache.get('u3')).toBeUndefined();
  });
});
