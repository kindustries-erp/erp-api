import { toCents } from './netoff-validation.engine';

export interface OpenDocument {
  id: string;
  /** `YYYY-MM-DD`; không có ngày thì xếp sau cùng. */
  date: string | null;
  remaining: number;
}

export interface ProposedAllocation {
  targetId: string;
  amount: number;
}

const byAge = (a: OpenDocument, b: OpenDocument) =>
  (a.date ?? '9999').localeCompare(b.date ?? '9999') ||
  a.id.localeCompare(b.id);

/**
 * Rải số tiền còn lại của một nguồn vào các chứng từ còn nợ, cũ nhất trước (thuần).
 * Chứng từ cuối nhận phần còn thiếu; tiền dư không gắn vào đâu.
 */
export function allocateOldestFirst(
  available: number,
  documents: OpenDocument[],
): ProposedAllocation[] {
  let left = toCents(available);
  const proposals: ProposedAllocation[] = [];
  for (const document of [...documents].sort(byAge)) {
    if (left <= 0) break;
    const amount = Math.min(left, toCents(document.remaining));
    if (amount <= 0) continue;
    proposals.push({ targetId: document.id, amount: amount / 100 });
    left -= amount;
  }
  return proposals;
}
