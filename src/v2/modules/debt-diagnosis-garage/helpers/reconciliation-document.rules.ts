/** Tình trạng dùng của một chứng từ. NONE: không tính (nội bộ, đã hủy, chưa thanh toán). */
export type DocumentUse = 'FREE' | 'PART' | 'USED' | 'EXCEED' | 'NONE';

const TOLERANCE = 1;

/** `linked`: đã gắn với phiếu dịch vụ, kể cả khi chưa cấn số tiền nào. */
export function documentUse(d: {
  counted: number;
  used: number;
  linked: boolean;
}): DocumentUse {
  if (d.used > d.counted + TOLERANCE) return 'EXCEED';
  if (d.counted <= TOLERANCE) return 'NONE';
  if (d.used <= TOLERANCE) return d.linked ? 'PART' : 'FREE';
  return d.counted - d.used > TOLERANCE ? 'PART' : 'USED';
}

/**
 * Phương thức có tiền về tài khoản công ty nên phải thấy trên sao kê. Quẹt POS về ngân hàng như chuyển khoản;
 * "Chuyển khoản khác" và "Khác" là tiền không qua tài khoản công ty.
 */
export const needsStatement = (method: string) =>
  ['chuyển khoản', 'thẻ tín dụng'].includes(method.trim().toLowerCase());

/** "Còn phải thu. Thiếu sao kê. " thành từng nhãn để lọc. */
export const verdictLabels = (verdict: string): string[] =>
  verdict
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean);

/** Garage không liên quan VinFast: bỏ khỏi bảng hóa đơn đầu vào. */
export const isVinfastSeller = (name: string) =>
  name.toUpperCase().replace(/\s+/g, '').includes('VINFAST');
