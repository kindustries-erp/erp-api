/**
 * Diễn giải của dòng chiết khấu/giảm trừ. Viết theo cú pháp chung của JavaScript và Postgres
 * (so khớp không phân biệt hoa thường) để hàm thuần và câu SQL dùng cùng một mẫu.
 * "Giảm xóc", "giảm chấn" là phụ tùng nên loại ra.
 */
export const DISCOUNT_TEXT_PATTERN =
  '^\\s*(gi[aả]m(?!\\s*(x[oó]c|s[oó]c|ch[aấ]n))|chi[eế]t\\s+kh[aấ]u|(m[uứ]c\\s+)?kh[aấ]u\\s+tr[uừ]|kho[aả]n\\s+mi[eễ]n\\s+th[uư][oờ]ng)';

const DISCOUNT_TEXT = new RegExp(DISCOUNT_TEXT_PATTERN, 'iu');

/** Sai số làm tròn khi so tổng các dòng với đầu hóa đơn: nửa đồng mỗi dòng, tối thiểu 2 đồng. */
export const lineSumTolerance = (lineCount: number): number =>
  Math.max(2, lineCount / 2);

export interface DiscountCandidateLine {
  id: string;
  description: string | null;
  preVatAmount: number;
  /** Đã biết loại dòng từ XML hoặc Cổng thuế thì không suy đoán nữa. */
  lineKind?: string;
}

/**
 * Dòng chiết khấu của hóa đơn lưu trước khi có `lineKind`: tiền ghi số dương nhưng tổng hóa đơn trừ đi.
 * Chỉ nhận khi diễn giải là chiết khấu/giảm trừ VÀ đổi dấu các dòng đó thì tổng khớp đầu hóa đơn;
 * có hóa đơn thu riêng khoản khấu trừ nên không được dựa vào chữ.
 */
export function inferDiscountLineIds(
  lines: DiscountCandidateLine[],
  invoicePreVatAmount: number,
): ReadonlySet<string> {
  const candidates = lines.filter(
    (line) =>
      !line.lineKind &&
      line.preVatAmount > 0 &&
      DISCOUNT_TEXT.test(line.description ?? ''),
  );
  if (candidates.length === 0) return new Set();

  const tolerance = lineSumTolerance(lines.length);
  const sum = lines.reduce(
    (total, line) =>
      total +
      (line.lineKind === 'DISCOUNT'
        ? -Math.abs(line.preVatAmount)
        : line.preVatAmount),
    0,
  );
  const discount = candidates.reduce((t, line) => t + line.preVatAmount, 0);
  const matches = (value: number) =>
    Math.abs(value - invoicePreVatAmount) <= tolerance;

  return !matches(sum) && matches(sum - 2 * discount)
    ? new Set(candidates.map((line) => line.id))
    : new Set();
}
