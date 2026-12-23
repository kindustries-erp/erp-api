import type { SinvoiceInvoicePayload } from '../sinvoice.types';
import type { EinvoiceSummary } from '../contracts/einvoice-draft.contract';

const text = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

/** Tóm tắt hóa đơn từ payload gửi Viettel, để màn hình hiện đúng số sẽ in trên hóa đơn. */
export function summarizeEinvoicePayload(
  payload: SinvoiceInvoicePayload | null | undefined,
): EinvoiceSummary | null {
  const totals = payload?.summarizeInfo;
  if (!payload || !totals) return null;
  const buyer = payload.buyerInfo ?? {};
  const items = payload.itemInfo ?? [];
  return {
    buyerName: text(buyer.buyerLegalName) ?? text(buyer.buyerName),
    buyerTaxCode: text(buyer.buyerTaxCode),
    buyerAddress: text(buyer.buyerAddressLine),
    lineCount: items.filter((i) => i.selection === 1).length,
    deductionAmount: items.reduce(
      (s, i) => (i.selection === 3 ? s + i.itemTotalAmountWithoutTax : s),
      0,
    ),
    amountBeforeTax: totals.totalAmountWithoutTax,
    taxAmount: totals.totalTaxAmount,
    totalAmountWithTax: totals.totalAmountWithTax,
  };
}
