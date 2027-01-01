import { normalizeSearchKeyword } from '@/common/utils/query-builder.util';
import type { QuestionTerms } from '@/common/utils/question-terms.util';
import { normalizeVietnamese } from '@/v2/core/platform/base/helpers/text-normalize.util';

/** Bỏ dấu, dấu cách và ký hiệu để so biển số, mã phiếu. Cùng quy tắc với `COMPACT_SQL`. */
export const compactText = (value: string | null | undefined): string =>
  normalizeVietnamese(value).replace(/ /g, '');

/** Mã phiếu hoặc phần đuôi: `GR-PDV2612-0065`, `2612-0065`, `PDV2612 0065`, `...-0008-Copy1`. */
const CODE_TOKEN =
  /(?<![a-z\d])(?:[a-z][a-z-]*)?\d{4,8}[- ]?\d{3,4}(?!\d|[.,]\d)(?:[- ]?copy\d+)*/g;

/** Các phần giống mã phiếu trong câu hỏi, đã rút gọn. */
export function caseCodeTokens(question: string): string[] {
  const text = normalizeSearchKeyword(question);
  return [...new Set((text.match(CODE_TOKEN) ?? []).map(compactText))];
}

/**
 * Chọn phiếu khớp mã. Mã phải kết thúc bằng phần đã gõ, nên `...-0008` không dính `...-0008-Copy1`.
 * Câu hỏi có đủ cả mã thì chỉ lấy đúng mã đó, không lấy phiếu khác cùng phần đuôi.
 */
export function pickByCode<T extends { code: string }>(
  question: string,
  rows: T[],
): T[] {
  const tight = compactText(question);
  const picked = caseCodeTokens(question).flatMap((token) => {
    const ending = rows.filter((r) => compactText(r.code).endsWith(token));
    const whole = ending.filter((r) => tight.includes(compactText(r.code)));
    return whole.length ? whole : ending;
  });
  return [...new Set(picked)];
}

/** Số tiền cần tìm: số chắc chắn là tiền và dãy số trần. */
export const questionAmounts = (terms: QuestionTerms): number[] =>
  [...new Set([...terms.amounts, ...terms.numbers.map(Number)])].filter(
    (n) => n > 0 && Number.isSafeInteger(n),
  );

/** Từ hay gặp khi hỏi về phiếu dịch vụ, không phải tên khách. */
export const CASE_QUESTION_WORDS = [
  ...'xe biển bien số so phiếu phieu dịch dich vụ vu khách khach hàng hang chủ chu nợ no vì vi thái thai đang dang tiến tien độ ro pdv'.split(
    ' ',
  ),
];
