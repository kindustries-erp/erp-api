/**
 * SĐT khách garage lưu dạng Zalo OA nhận được: `84` + 9 số (không có `+`, không có `0` đầu).
 * Nhận `0912345678`, `+84 912 345 678`, `84912345678`, `912345678`.
 */
export const GARAGE_PHONE_PATTERN = /^84\d{9}$/;

const digitsOf = (raw: string) => raw.replace(/\D/g, '');

/** Phần số thuê bao (bỏ `84`/`0` đầu). Dùng cho cả số đầy đủ lẫn phần đang gõ dở. */
export function phoneLocalDigits(raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  const digits = digitsOf(text);
  if (text.startsWith('+84')) return digits.slice(2);
  if (digits.startsWith('84') && digits.length >= 11) return digits.slice(2);
  if (digits.startsWith('0')) return digits.slice(1);
  return digits;
}

/** Chuẩn hóa về `84xxxxxxxxx`; không đúng 9 số thuê bao thì trả `null`. */
export function normalizeVnPhone(
  raw: string | null | undefined,
): string | null {
  const local = phoneLocalDigits(raw);
  return /^\d{9}$/.test(local) ? `84${local}` : null;
}

/** Tên bỏ dấu, chữ thường, gộp khoảng trắng: dùng để gợi ý theo tên. */
export function toNameSearch(name: string | null | undefined): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
