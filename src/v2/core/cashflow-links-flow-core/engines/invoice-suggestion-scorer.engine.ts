import type {
  CashflowLinkTarget,
  CashflowLinkVoucher,
} from '../contracts/cashflow-links-flow-core.contract';

/** Dòng tiền cần gợi ý: thêm diễn giải để dò số hóa đơn. */
export interface SuggestionVoucher extends CashflowLinkVoucher {
  description: string | null;
}

/** Hóa đơn ứng viên: thêm số hóa đơn trần để dò trong diễn giải. */
export interface SuggestionCandidate extends CashflowLinkTarget {
  invoiceNo: string | null;
}

export type SuggestionGrade = 'HIGH' | 'MEDIUM' | 'LOW';

export type SuggestionReason =
  | 'AMOUNT_EXACT'
  | 'AMOUNT_NEAR'
  | 'AMOUNT_CLOSE'
  | 'PARTNER'
  | 'INVOICE_NO_IN_DESCRIPTION'
  | 'DATE_NEAR'
  | 'DATE_CLOSE';

export interface ScoredSuggestion {
  candidate: SuggestionCandidate;
  score: number;
  grade: SuggestionGrade;
  reasons: SuggestionReason[];
  /** Tiền dòng tiền − tiền hóa đơn (VND). */
  amountDiff: number;
  /** Số ngày giữa ngày giao dịch và ngày hóa đơn (trị tuyệt đối). */
  dayGap: number | null;
}

const DAY_MS = 86_400_000;

const toCents = (vnd: number): number => Math.round(vnd * 100);

function dayGap(a: string, b: string | null): number | null {
  if (!b) return null;
  return Math.round(Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS);
}

/** Số hóa đơn (bỏ số 0 đầu, tối thiểu 3 chữ số) có đứng riêng trong diễn giải không. */
export function descriptionMentionsInvoice(
  description: string | null,
  invoiceNo: string | null,
): boolean {
  const no = (invoiceNo ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (no.length < 3 || !description) return false;
  return new RegExp(`(^|\\D)0*${no}(\\D|$)`).test(description);
}

function amountScore(diffCents: number, amountCents: number) {
  const abs = Math.abs(diffCents);
  if (abs < 100) return { points: 50, reason: 'AMOUNT_EXACT' as const };
  if (abs <= Math.max(100_000, amountCents * 0.01)) {
    return { points: 30, reason: 'AMOUNT_NEAR' as const };
  }
  if (abs <= amountCents * 0.05) {
    return { points: 15, reason: 'AMOUNT_CLOSE' as const };
  }
  return null;
}

function gradeOf(score: number): SuggestionGrade {
  if (score >= 80) return 'HIGH';
  if (score >= 50) return 'MEDIUM';
  return 'LOW';
}

/**
 * Chấm điểm một hóa đơn cho một dòng tiền (thuần, không I/O). Sai chiều tiền hoặc bị chặn
 * (`blockedReason`) thì loại (null). Điểm: tiền (50/30/15) + đối tác (30) + số HĐ trong
 * diễn giải (40) + ngày gần (15 khi ≤ 3 ngày, 8 khi ≤ 15 ngày). Không có tiêu chí nào thì loại.
 */
export function scoreInvoiceSuggestion(
  voucher: SuggestionVoucher,
  candidate: SuggestionCandidate,
): ScoredSuggestion | null {
  if (candidate.blockedReason) return null;
  if (candidate.direction && candidate.direction !== voucher.direction) {
    return null;
  }
  const reasons: SuggestionReason[] = [];
  let score = 0;
  const diffCents = toCents(voucher.amount) - toCents(candidate.amount);
  const amount = amountScore(diffCents, toCents(candidate.amount));
  if (amount) {
    score += amount.points;
    reasons.push(amount.reason);
  }
  if (voucher.partnerId && voucher.partnerId === candidate.partnerId) {
    score += 30;
    reasons.push('PARTNER');
  }
  if (descriptionMentionsInvoice(voucher.description, candidate.invoiceNo)) {
    score += 40;
    reasons.push('INVOICE_NO_IN_DESCRIPTION');
  }
  if (!reasons.length) return null;
  const gap = dayGap(voucher.transDate, candidate.issueDate);
  if (gap != null && gap <= 3) {
    score += 15;
    reasons.push('DATE_NEAR');
  } else if (gap != null && gap <= 15) {
    score += 8;
    reasons.push('DATE_CLOSE');
  }
  return {
    candidate,
    score,
    grade: gradeOf(score),
    reasons,
    amountDiff: diffCents / 100,
    dayGap: gap,
  };
}

/** Chấm điểm và xếp hạng: điểm giảm dần, cùng điểm thì ngày gần hơn, rồi theo mã. */
export function rankInvoiceSuggestions(
  voucher: SuggestionVoucher,
  candidates: SuggestionCandidate[],
  limit: number,
): ScoredSuggestion[] {
  return candidates
    .map((c) => scoreInvoiceSuggestion(voucher, c))
    .filter((s): s is ScoredSuggestion => s !== null)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.dayGap ?? Infinity) - (b.dayGap ?? Infinity) ||
        a.candidate.code.localeCompare(b.candidate.code),
    )
    .slice(0, limit);
}
