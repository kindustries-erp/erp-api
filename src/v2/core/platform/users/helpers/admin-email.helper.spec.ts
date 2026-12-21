import { isAdminEmail } from './admin-email.helper';

describe('isAdminEmail', () => {
  it('chấp nhận admin@liouni.com và admin-*@liouni.com (không phân biệt hoa thường, bỏ khoảng trắng)', () => {
    expect(isAdminEmail('admin@liouni.com')).toBe(true);
    expect(isAdminEmail('  Admin@Liouni.COM  ')).toBe(true);
    expect(isAdminEmail('admin-son@liouni.com')).toBe(true);
    expect(isAdminEmail('ADMIN-E2E@LIOUNI.COM')).toBe(true);
    expect(isAdminEmail('admin-1.2_3@liouni.com')).toBe(true);
  });

  it('từ chối các email không đúng mẫu hoặc rỗng', () => {
    expect(isAdminEmail('admin-@liouni.com')).toBe(false);
    expect(isAdminEmail('admin1@liouni.com')).toBe(false);
    expect(isAdminEmail('user@liouni.com')).toBe(false);
    expect(isAdminEmail('admin-son@gmail.com')).toBe(false);
    expect(isAdminEmail('admin@liouni.com.evil.com')).toBe(false);
    expect(isAdminEmail('foo admin@liouni.com')).toBe(false);
    expect(isAdminEmail('')).toBe(false);
    expect(isAdminEmail(null)).toBe(false);
    expect(isAdminEmail(undefined)).toBe(false);
  });
});
