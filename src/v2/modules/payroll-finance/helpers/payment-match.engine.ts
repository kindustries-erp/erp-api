import type {
  PaymentLine,
  PaymentSuggestion,
  PayMatch,
  PayVoucher,
} from '../payroll.types';

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Ghép khoản đã khớp vào từng dòng lương; phiếu chi đã mất thì không tính là đã trả. */
export function withPayments(
  lines: Omit<PaymentLine, 'paid' | 'remaining' | 'matches'>[],
  matches: PayMatch[],
): PaymentLine[] {
  return lines.map((line) => {
    const own = matches.filter((m) => m.lineId === line.lineId);
    const paid = own.reduce((t, m) => t + (m.voucherCode ? m.amount : 0), 0);
    return { ...line, paid, remaining: line.net - paid, matches: own };
  });
}

/**
 * Gợi ý người nhận cho một phiếu chi, chỉ khi chắc: trả hết cả bảng, nội dung có tên đúng một người,
 * hoặc số tiền bằng đúng phần còn thiếu của đúng một người. Còn lại để người dùng tự chọn.
 */
export function suggestMatch(
  voucher: PayVoucher,
  lines: PaymentLine[],
): PaymentSuggestion | null {
  const left = voucher.amount - voucher.matched;
  const owed = lines.filter((l) => l.remaining > 0);
  if (left <= 0 || !owed.length) return null;
  const item = (line: PaymentLine) => ({
    lineId: line.lineId,
    amount: Math.min(left, line.remaining),
  });

  const text = ` ${fold(voucher.description ?? '')} `;
  const named = owed.filter((l) => text.includes(` ${fold(l.fullName)} `));
  if (named.length === 1) return { reason: 'NAME', items: named.map(item) };

  if (owed.reduce((t, l) => t + l.remaining, 0) === left) {
    return {
      reason: 'ALL',
      items: owed.map((l) => ({ lineId: l.lineId, amount: l.remaining })),
    };
  }
  const exact = owed.filter((l) => l.remaining === left);
  return exact.length === 1
    ? { reason: 'AMOUNT', items: exact.map(item) }
    : null;
}
