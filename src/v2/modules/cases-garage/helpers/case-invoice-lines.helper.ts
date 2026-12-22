import { BadRequestException } from '@nestjs/common';

/**
 * Quy tắc dòng xuất hóa đơn (chế độ "Xuất hóa đơn theo hạng mục riêng"). Hàm thuần, không đụng DB.
 * Dòng hóa đơn khác dòng thực làm nhưng tổng có thuế phải bằng tổng phiếu (`totalAmountWithTax`).
 */

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const n = (v: number | string | null | undefined) => Number(v ?? 0) || 0;

/** Lệch dưới 1 đồng coi là khớp (làm tròn từng dòng; hóa đơn VN tính theo đồng). */
export const INVOICE_TOTAL_TOLERANCE = 1;

export interface InvoiceLineAmountInput {
  quantity?: number | string | null;
  unitPrice?: number | string | null;
  lineDiscountAmount?: number | string | null;
  taxRate?: number | string | null;
}

export interface InvoiceLineAmounts {
  amountBeforeTax: number;
  amountWithTax: number;
}

/** Trước thuế = SL × đơn giá − chiết khấu; có thuế = trước thuế × (1 + VAT%). Thiếu SL thì coi là 1. */
export function computeInvoiceLineAmounts(
  line: InvoiceLineAmountInput,
): InvoiceLineAmounts {
  const qty = line.quantity == null ? 1 : n(line.quantity);
  const before = r2(qty * n(line.unitPrice) - n(line.lineDiscountAmount));
  return {
    amountBeforeTax: before,
    amountWithTax: r2(before * (1 + n(line.taxRate) / 100)),
  };
}

export interface InvoiceLinesSummary {
  /** Phiếu đang bật chế độ dòng hóa đơn riêng. */
  enabled: boolean;
  lineCount: number;
  /** Σ thành tiền có thuế của dòng hóa đơn. */
  total: number;
  /** Tổng có thuế của phiếu (theo dòng thực làm). */
  caseTotal: number;
  /** `total − caseTotal`. */
  difference: number;
  /** Chế độ tắt luôn `true`; bật thì phải có dòng và lệch dưới 1 đồng. */
  matched: boolean;
}

export function summarizeInvoiceLines(
  enabled: boolean,
  lines: ReadonlyArray<{ amountWithTax: number | string | null }>,
  caseTotal: number | string | null,
): InvoiceLinesSummary {
  const total = r2(lines.reduce((s, l) => s + n(l.amountWithTax), 0));
  const target = r2(n(caseTotal));
  const difference = r2(total - target);
  return {
    enabled,
    lineCount: lines.length,
    total,
    caseTotal: target,
    difference,
    matched:
      !enabled ||
      (lines.length > 0 && Math.abs(difference) < INVOICE_TOTAL_TOLERANCE),
  };
}

const vnd = (v: number) =>
  `${v.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} đ`;

/** Câu báo lệch dùng chung cho lưu dòng, chuyển Hoàn thành và xuất file. */
export function invoiceMismatchMessage(s: InvoiceLinesSummary): string {
  if (s.lineCount === 0)
    return 'Phiếu bật xuất hóa đơn riêng nhưng chưa có dòng hóa đơn.';
  return `Tổng dòng hóa đơn ${vnd(s.total)} khác tổng phiếu ${vnd(s.caseTotal)} (chênh ${vnd(s.difference)}).`;
}

export function assertInvoiceLinesMatched(
  s: InvoiceLinesSummary,
  prefix = '',
): void {
  if (!s.matched)
    throw new BadRequestException(`${prefix}${invoiceMismatchMessage(s)}`);
}

export interface ActualLineForDraft {
  id: string;
  lineNumber: number;
  description: string | null;
  productCode: string | null;
  productName: string | null;
  productTypeCode: string | null;
  unitName: string | null;
  quantity: number | string | null;
  unitPrice: number | string | null;
  taxRate: number | string | null;
  amountWithTax: number | string | null;
}

export interface InvoiceLineDraft extends InvoiceLineAmounts {
  lineNumber: number;
  description: string | null;
  productCode: string | null;
  productName: string | null;
  productTypeCode: string | null;
  unitName: string | null;
  quantity: number | null;
  unitPrice: number | null;
  lineDiscountAmount: number | null;
  taxRate: number | null;
  sourceLineId: string | null;
}

/** Đơn giá và chiết khấu (≥ 0) để dòng ra đúng `before` trước thuế. */
function priceFor(
  qty: number,
  unitPrice: number,
  before: number,
): { unitPrice: number; discount: number } {
  let price = unitPrice;
  if (r2(qty * price) < before) {
    price = r2(before / qty);
    while (r2(qty * price) < before) price = r2(price + 0.01);
  }
  return { unitPrice: price, discount: r2(qty * price - before) };
}

function toDraft(
  line: ActualLineForDraft,
  index: number,
  targetWithTax: number,
): InvoiceLineDraft {
  const qty =
    line.quantity == null || n(line.quantity) <= 0 ? 1 : n(line.quantity);
  const rate = n(line.taxRate);
  const before = r2(targetWithTax / (1 + rate / 100));
  const p = priceFor(qty, n(line.unitPrice), before);
  const draft = {
    lineNumber: index + 1,
    description: line.description,
    productCode: line.productCode,
    productName: line.productName,
    productTypeCode: line.productTypeCode,
    unitName: line.unitName,
    quantity: qty,
    unitPrice: p.unitPrice,
    lineDiscountAmount: p.discount || null,
    taxRate: line.taxRate == null ? null : rate,
    sourceLineId: line.id,
  };
  return { ...draft, ...computeInvoiceLineAmounts(draft) };
}

/**
 * Bản nháp dòng hóa đơn từ dòng thực làm: chia tổng phiếu theo tỷ lệ thành tiền có thuế từng dòng (giống
 * cách phiếu chia chiết khấu cả phiếu), phần làm tròn dồn vào dòng lớn nhất. Không lưu.
 */
export function draftInvoiceLinesFromActual(
  actual: ReadonlyArray<ActualLineForDraft>,
  caseTotal: number | string | null,
): InvoiceLineDraft[] {
  const lines = [...actual].sort((a, b) => a.lineNumber - b.lineNumber);
  const sumWithTax = lines.reduce((s, l) => s + n(l.amountWithTax), 0);
  const target = r2(n(caseTotal));
  if (!lines.length) return [];
  // Tổng dịch vụ thực làm bằng 0 thì không chia được: sao chép nguyên dòng, người dùng tự sửa tiền.
  if (sumWithTax <= 0)
    return lines.map((l, i) => toDraft(l, i, n(l.amountWithTax)));
  const ratio = target / sumWithTax;
  const drafts = lines.map((l, i) => toDraft(l, i, n(l.amountWithTax) * ratio));
  const residual = r2(target - drafts.reduce((s, d) => s + d.amountWithTax, 0));
  if (residual !== 0) {
    const big = drafts.reduce(
      (best, d, i) => (d.amountWithTax > drafts[best].amountWithTax ? i : best),
      0,
    );
    drafts[big] = toDraft(
      lines[big],
      big,
      drafts[big].amountWithTax + residual,
    );
  }
  return drafts;
}
