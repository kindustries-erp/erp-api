import type {
  SinvoiceCredentials,
  SinvoiceDraftInput,
  SinvoiceInvoicePayload,
  SinvoiceItemInfo,
  SinvoiceLineInput,
  SinvoiceNoteItem,
  SinvoiceTaxBreakdown,
} from './sinvoice.types';

/** Các mức thuế suất VAT (%) hợp lệ; danh sách gốc duy nhất ở API. */
export const VAT_PERCENT_RATES = [0, 5, 8, 10] as const;

/** Viettel chỉ nhận các mức này; -2 = không chịu thuế. */
export const SINVOICE_TAX_RATES = [-2, -1, ...VAT_PERCENT_RATES] as const;
export const SINVOICE_NO_TAX = -2;

const r2 = (v: number) => Math.round(v * 100) / 100;
const cut = (v: string | null | undefined, max: number) => {
  const t = v?.trim();
  return t ? t.slice(0, max) : undefined;
};

/**
 * Chia `target` (đồng) theo tỷ lệ trọng số, mỗi phần là số nguyên đồng; phần làm tròn dồn vào phần lớn
 * nhất. Tổng trọng số bằng 0 thì chia đều.
 */
export function allocateToTotal(
  weights: ReadonlyArray<number>,
  target: number,
): number[] {
  if (!weights.length) return [];
  const total = Math.round(target);
  const sum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  const shares = weights.map((w) =>
    Math.round(
      sum > 0 ? (Math.max(0, w) * total) / sum : total / weights.length,
    ),
  );
  const residual = total - shares.reduce((s, v) => s + v, 0);
  if (residual !== 0) {
    const big = shares.reduce((b, v, i) => (v > shares[b] ? i : b), 0);
    shares[big] += residual;
  }
  return shares;
}

/** Thuế suất gửi Viettel: null là không chịu thuế. Mức lạ thì báo lỗi để người dùng sửa dòng. */
export function toSinvoiceTaxRate(rate: number | null): number {
  if (rate == null) return SINVOICE_NO_TAX;
  const v = Number(rate);
  if (!(SINVOICE_TAX_RATES as readonly number[]).includes(v))
    throw new Error(
      `Thuế suất ${v}% không hợp lệ với SInvoice (chỉ nhận ${VAT_PERCENT_RATES.join(', ')} hoặc không chịu thuế).`,
    );
  return v;
}

function toItem(
  line: SinvoiceLineInput,
  lineNumber: number,
  selection: 1 | 3 = 1,
): SinvoiceItemInfo {
  const qty = line.quantity > 0 ? line.quantity : 1;
  const rate = toSinvoiceTaxRate(line.taxRate);
  const before = Math.round(line.amountBeforeTax);
  const withTax = Math.round(line.amountWithTax);
  return {
    lineNumber,
    selection,
    itemCode: cut(line.itemCode, 50),
    itemName: cut(line.itemName, 500) ?? `Hạng mục ${lineNumber}`,
    unitName: cut(line.unitName, 300),
    quantity: qty,
    // Chiết khấu đã trừ vào thành tiền nên đơn giá = trước thuế / SL; Viettel cho lệch 5 đơn vị.
    unitPrice: r2(before / qty),
    itemTotalAmountWithoutTax: before,
    taxPercentage: rate,
    taxAmount: rate > 0 ? withTax - before : 0,
    itemTotalAmountWithTax: rate > 0 ? withTax : before,
    discount: 0,
    ...(selection === 3 ? { isIncreaseItem: false as const } : {}),
  };
}

/** Dòng giảm trừ mang số dương nhưng trừ khỏi tổng. */
const signOf = (it: SinvoiceItemInfo) => (it.selection === 3 ? -1 : 1);

function breakdowns(items: SinvoiceItemInfo[]): SinvoiceTaxBreakdown[] {
  const map = new Map<number, SinvoiceTaxBreakdown>();
  for (const it of items) {
    const b = map.get(it.taxPercentage) ?? {
      taxPercentage: it.taxPercentage,
      taxableAmount: 0,
      taxAmount: 0,
    };
    b.taxableAmount += signOf(it) * it.itemTotalAmountWithoutTax;
    b.taxAmount += signOf(it) * it.taxAmount;
    map.set(it.taxPercentage, b);
  }
  return [...map.values()].sort((a, b) => a.taxPercentage - b.taxPercentage);
}

/**
 * Dựng payload `createOrUpdateInvoiceDraft` / `createInvoiceDraftPreview` (TT78, VND, chưa thanh toán,
 * hình thức TM/CK). Thứ tự dòng: ghi chú, hàng hóa, giảm trừ. Số tiền làm tròn đồng, tổng cộng từ dòng.
 */
export function buildSinvoiceDraftPayload(
  creds: Pick<
    SinvoiceCredentials,
    'templateCode' | 'invoiceSeries' | 'invoiceType'
  >,
  input: SinvoiceDraftInput,
): SinvoiceInvoicePayload {
  if (!input.lines.length)
    throw new Error('Hóa đơn nháp cần ít nhất một dòng hàng.');
  const noteName = cut(input.noteLine, 500);
  const note: SinvoiceNoteItem[] = noteName
    ? [{ lineNumber: 1, selection: 2, itemName: noteName }]
    : [];
  const items = input.lines.map((l, i) => toItem(l, note.length + i + 1));
  if (input.discountLine)
    items.push(toItem(input.discountLine, note.length + items.length + 1, 3));
  const totalWithoutTax = items.reduce(
    (s, i) => s + signOf(i) * i.itemTotalAmountWithoutTax,
    0,
  );
  const totalTax = items.reduce((s, i) => s + signOf(i) * i.taxAmount, 0);
  if (totalWithoutTax < 0 || totalTax < 0)
    throw new Error('Khoản giảm trừ lớn hơn tiền hàng của hóa đơn.');
  const b = input.buyer;
  const buyerInfo: Record<string, unknown> = {
    buyerName: cut(b.buyerName, 100),
    buyerLegalName: cut(b.buyerLegalName, 400),
    buyerTaxCode: cut(b.buyerTaxCode, 20),
    buyerAddressLine: cut(b.buyerAddressLine, 1200),
    buyerEmail: cut(b.buyerEmail, 2000),
    buyerPhoneNumber: cut(b.buyerPhoneNumber, 15),
    buyerCode: cut(b.buyerCode, 400),
    buyerNotGetInvoice: 0,
  };
  if (cut(b.buyerIdNo, 200)) {
    buyerInfo.buyerIdType = '1';
    buyerInfo.buyerIdNo = cut(b.buyerIdNo, 200);
  }
  return {
    generalInvoiceInfo: {
      invoiceType: creds.invoiceType || '1',
      templateCode: creds.templateCode,
      invoiceSeries: creds.invoiceSeries,
      currencyCode: 'VND',
      exchangeRate: 1,
      adjustmentType: '1',
      paymentStatus: false,
      cusGetInvoiceRight: true,
      transactionUuid: input.transactionUuid,
    },
    buyerInfo: Object.fromEntries(
      Object.entries(buyerInfo).filter(([, v]) => v !== undefined),
    ),
    payments: [{ paymentMethodName: 'TM/CK' }],
    itemInfo: [
      ...note,
      ...items.map(
        (i) =>
          Object.fromEntries(
            Object.entries(i).filter(([, v]) => v !== undefined),
          ) as unknown as SinvoiceItemInfo,
      ),
    ],
    taxBreakdowns: breakdowns(items),
    summarizeInfo: {
      totalAmountWithoutTax: totalWithoutTax,
      totalTaxAmount: totalTax,
      totalAmountWithTax: totalWithoutTax + totalTax,
      totalAmountAfterDiscount: totalWithoutTax,
      discountAmount: input.discountLine
        ? Math.round(input.discountLine.amountBeforeTax)
        : 0,
    },
  };
}
