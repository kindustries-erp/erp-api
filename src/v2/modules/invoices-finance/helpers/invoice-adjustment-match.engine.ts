/**
 * Căn cứ ghép, từ chắc đến yếu:
 * - REFERENCE: hóa đơn điều chỉnh nêu đúng số và ký hiệu hóa đơn gốc.
 * - UNIQUE: chỉ một hóa đơn "bị điều chỉnh" có cùng đối tác, cùng số tiền.
 * - SAME_AMOUNT: nhiều hóa đơn cùng số tiền, hệ thống chia theo ngày; kế toán phải xem lại.
 * - MANUAL: kế toán tự chọn.
 */
export const MATCH_BASES = [
  'REFERENCE',
  'UNIQUE',
  'SAME_AMOUNT',
  'MANUAL',
] as const;
export type MatchBasis = (typeof MATCH_BASES)[number];

/** Không gợi ý được: hóa đơn gốc được nêu không có trong hệ thống, hoặc không tìm thấy gì. */
export const NO_MATCH_REASONS = ['ORIGINAL_MISSING', 'NOT_FOUND'] as const;
export type NoMatchReason = (typeof NO_MATCH_REASONS)[number];

export interface MatchInvoice {
  id: string;
  direction: string;
  sellerTaxCode: string | null;
  partnerTaxCode: string | null;
  invoiceDate: string;
  totalAmount: number;
  /** Nội dung các dòng hàng, để phân biệt hóa đơn cùng số tiền. */
  lines: string[];
}

export interface PendingAdjustment extends MatchInvoice {
  /** Số hóa đơn gốc đã chuẩn hóa và ký hiệu đã bỏ số mẫu; null khi không nêu. */
  reference: { invoiceNo: string; serial: string } | null;
}

export interface OriginalInvoice extends MatchInvoice {
  invoiceNo: string;
  serial: string;
  /** Cổng thuế báo "bị điều chỉnh". */
  adjusted: boolean;
  /** Giá trị sau các lần điều chỉnh đã ghép. */
  effectiveAmount: number;
  hasMatches: boolean;
}

export interface MatchSuggestion {
  adjustingId: string;
  originalId: string | null;
  basis: Exclude<MatchBasis, 'MANUAL'> | null;
  reason: NoMatchReason | null;
}

const EPSILON = 0.005;

const sameOwner = (a: MatchInvoice, o: MatchInvoice): boolean =>
  a.direction === o.direction &&
  (a.sellerTaxCode ?? '') === (o.sellerTaxCode ?? '') &&
  a.id !== o.id &&
  o.invoiceDate <= a.invoiceDate;

const content = (invoice: MatchInvoice): string =>
  invoice.lines.join('|').trim().toLowerCase();

/**
 * Gợi ý hóa đơn gốc cho từng hóa đơn điều chỉnh chưa ghép. Hàm thuần: không đọc DB, không ghi.
 * Mỗi hóa đơn gốc chỉ được gợi ý theo số tiền một lần; nêu số gốc thì nhiều hóa đơn cùng trỏ một gốc được.
 */
export function suggestMatches(
  pending: PendingAdjustment[],
  originals: OriginalInvoice[],
): MatchSuggestion[] {
  const result = new Map<string, MatchSuggestion>();
  const taken = new Set<string>();
  const left = new Map(originals.map((o) => [o.id, o.effectiveAmount]));
  const assign = (
    a: PendingAdjustment,
    o: OriginalInvoice,
    basis: MatchSuggestion['basis'],
  ) => {
    taken.add(o.id);
    left.set(o.id, (left.get(o.id) ?? 0) + a.totalAmount);
    result.set(a.id, {
      adjustingId: a.id,
      originalId: o.id,
      basis,
      reason: null,
    });
  };

  for (const a of pending) {
    if (!a.reference) continue;
    const { invoiceNo, serial } = a.reference;
    const named = originals
      .filter(
        (o) =>
          sameOwner(a, o) &&
          o.invoiceNo === invoiceNo &&
          (!serial || o.serial === serial),
      )
      .sort((x, y) => y.invoiceDate.localeCompare(x.invoiceDate))[0];
    if (!named) {
      // Đã nêu số gốc mà không có thì không đoán theo số tiền.
      result.set(a.id, {
        adjustingId: a.id,
        originalId: null,
        basis: null,
        reason: 'ORIGINAL_MISSING',
      });
    } else if ((left.get(named.id) ?? 0) + a.totalAmount >= -EPSILON) {
      assign(a, named, 'REFERENCE');
    }
  }

  const open = pending.filter((a) => !result.has(a.id));
  const free = (a: PendingAdjustment): OriginalInvoice[] =>
    a.totalAmount >= 0
      ? []
      : originals.filter(
          (o) =>
            sameOwner(a, o) &&
            o.adjusted &&
            !o.hasMatches &&
            !taken.has(o.id) &&
            (o.partnerTaxCode ?? '') === (a.partnerTaxCode ?? '') &&
            Math.abs(o.totalAmount + a.totalAmount) < EPSILON,
        );

  for (const a of open) {
    const all = free(a);
    const alike = all.filter((o) => content(a) && content(o) === content(a));
    const byContent = all.length > 1 && alike.length === 1;
    const [only, ...others] = byContent ? alike : all;
    if (!only || others.length) continue;
    const contested = open.some(
      (b) =>
        b.id !== a.id &&
        !result.has(b.id) &&
        (!byContent || content(b) === content(a)) &&
        free(b).some((o) => o.id === only.id),
    );
    if (!contested) assign(a, only, 'UNIQUE');
  }

  for (const a of open) {
    if (result.has(a.id)) continue;
    const [nearest] = free(a).sort(
      (x, y) =>
        y.invoiceDate.localeCompare(x.invoiceDate) ||
        x.invoiceNo.localeCompare(y.invoiceNo),
    );
    if (nearest) assign(a, nearest, 'SAME_AMOUNT');
    else
      result.set(a.id, {
        adjustingId: a.id,
        originalId: null,
        basis: null,
        reason: 'NOT_FOUND',
      });
  }
  return pending.map((a) => result.get(a.id)!);
}
