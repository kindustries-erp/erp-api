import type {
  AmountBase,
  PostingDirection,
  PostingRuleLine,
  PostingScope,
  RuleSide,
} from '@/v2/core/posting-flow-core';

/** Phần tiền (trước thuế, thuế) mà mỗi gốc số tiền phủ. */
const COVERAGE: Record<AmountBase, [number, number]> = {
  TOTAL: [1, 1],
  PRE_VAT: [1, 0],
  VAT: [0, 1],
};

function coverage(lines: PostingRuleLine[], side: RuleSide): string {
  return lines
    .filter((l) => l.side === side)
    .reduce(
      (sum, l) => [
        sum[0] + COVERAGE[l.amountBase][0],
        sum[1] + COVERAGE[l.amountBase][1],
      ],
      [0, 0],
    )
    .join(':');
}

/** Lỗi đầu tiên làm quy tắc không dựng được bút toán cân; `null` khi hợp lệ. */
export function findRuleLinesError(
  scope: PostingScope,
  direction: PostingDirection,
  lines: PostingRuleLine[],
): string | null {
  const debit = coverage(lines, 'DEBIT');
  const credit = coverage(lines, 'CREDIT');
  if (debit === '0:0' || credit === '0:0') {
    return 'Quy tắc cần ít nhất một dòng Nợ và một dòng Có.';
  }
  if (debit !== credit) {
    return 'Số tiền phía Nợ và phía Có của quy tắc không khớp nhau.';
  }
  if (lines.some((l) => l.accountSource === 'FIXED' && !l.accountId)) {
    return 'Dòng dùng tài khoản cố định phải chọn tài khoản.';
  }
  if (scope === 'INVOICE') {
    return lines.some((l) => l.accountSource === 'MONEY')
      ? 'Quy tắc hóa đơn không dùng tài khoản tiền.'
      : null;
  }
  // Dòng tiền: phần đã cấn công nợ được trừ khỏi vế đối ứng, nên mỗi phía đúng một dòng.
  if (lines.length !== 2 || lines.some((l) => l.amountBase !== 'TOTAL')) {
    return 'Quy tắc dòng tiền gồm đúng một dòng Nợ và một dòng Có theo tổng tiền.';
  }
  const moneySide: RuleSide = direction === 'IN' ? 'DEBIT' : 'CREDIT';
  if (lines.some((l) => l.accountSource === 'MONEY' && l.side !== moneySide)) {
    return 'Tài khoản tiền phải nằm ở phía Nợ khi thu và phía Có khi chi.';
  }
  return null;
}
