/**
 * Kiểm tra email có thuộc nhóm tài khoản quản trị hệ thống (`admin@liouni.com` hoặc `admin-*@liouni.com`).
 * Chuẩn hóa trim + chữ thường trước khi so khớp.
 */
const ADMIN_EMAIL_REGEX = /^admin(-[^@\s]+)?@liouni\.com$/;

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAIL_REGEX.test(email.trim().toLowerCase());
}
