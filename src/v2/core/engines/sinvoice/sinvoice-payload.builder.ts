import type {
  SinvoiceCredentials,
  SinvoiceDraftInput,
  SinvoiceInvoicePayload,
  SinvoiceItemInfo,
  SinvoiceLineInput,
  SinvoiceTaxBreakdown,
} from './sinvoice.types';

/** Viettel chỉ nhận các mức này; -2 = không chịu thuế. */
export const SINVOICE_TAX_RATES = [-2, -1, 0, 5, 8, 10] as const;
export const SINVOICE_NO_TAX = -2;

const r2 = (v: number) => Math.round(v * 100) / 100;
const cut = (v: string | null | undefined, max: number) => {
  const t = v?.trim();
  return t ? t.slice(0, max) : undefined;
};

export interface AllocatableLine {
  /** Trọng số chia: thành tiền có thuế hiện tại của dòng. */
  weight: number;
  taxRate: number | null;
  quantity: number;
}

export interface AllocatedAmounts {
  amountBeforeTax: number;
  amountWithTax: number;
}

/**
 * Chia `targetWithTax` (đồng) cho các dòng theo tỷ lệ trọng số, mỗi dòng ra số nguyên đồng; phần làm tròn
 * dồn vào dòng lớn nhất. Trước thuế = làm tròn(có thuế / (1 + VAT)), nên tiền thuế lệch ≤ 1đ so với
 * Viettel tự tính. Tổng trọng số bằng 0 thì chia đều.
 */
export function allocateToTotal(
  lines: ReadonlyArray<AllocatableLine>,
  targetWithTax: number,
): AllocatedAmounts[] {
  if (!lines.length) return [];
  const target = Math.round(targetWithTax);
  const sum = lines.reduce((s, l) => s + Math.max(0, l.weight), 0);
  const shares = lines.map((l) =>
    sum > 0
      ? Math.round((Math.max(0, l.weight) * target) / sum)
      : Math.round(target / lines.length),
  );
  const residual = target - shares.reduce((s, v) => s + v, 0);
  if (residual !== 0) {
    const big = shares.reduce((b, v, i) => (v > shares[b] ? i : b), 0);
    shares[big] += residual;
  }
  return shares.map((withTax, i) => {
    const rate = lines[i].taxRate ?? 0;
    return {
      amountWithTax: withTax,
      amountBeforeTax: Math.round(withTax / (1 + rate / 100)),
    };
  });
}

/** Thuế suất gửi Viettel: null là không chịu thuế. Mức lạ thì báo lỗi để người dùng sửa dòng. */
export function toSinvoiceTaxRate(rate: number | null): number {
  if (rate == null) return SINVOICE_NO_TAX;
  const v = Number(rate);
  if (!(SINVOICE_TAX_RATES as readonly number[]).includes(v))
    throw new Error(
      `Thuế suất ${v}% không hợp lệ với SInvoice (chỉ nhận 0, 5, 8, 10 hoặc không chịu thuế).`,
    );
  return v;
}

function toItem(line: SinvoiceLineInput, index: number): SinvoiceItemInfo {
  const qty = line.quantity > 0 ? line.quantity : 1;
  const rate = toSinvoiceTaxRate(line.taxRate);
  const before = Math.round(line.amountBeforeTax);
  const withTax = Math.round(line.amountWithTax);
  return {
    lineNumber: index + 1,
    selection: 1,
    itemCode: cut(line.itemCode, 50),
    itemName: cut(line.itemName, 500) ?? `Hạng mục ${index + 1}`,
    unitName: cut(line.unitName, 300),
    quantity: qty,
    // Chiết khấu đã trừ vào thành tiền nên đơn giá = trước thuế / SL; Viettel cho lệch 5 đơn vị.
    unitPrice: r2(before / qty),
    itemTotalAmountWithoutTax: before,
    taxPercentage: rate,
    taxAmount: rate > 0 ? withTax - before : 0,
    itemTotalAmountWithTax: rate > 0 ? withTax : before,
    discount: 0,
  };
}

function breakdowns(items: SinvoiceItemInfo[]): SinvoiceTaxBreakdown[] {
  const map = new Map<number, SinvoiceTaxBreakdown>();
  for (const it of items) {
    const b = map.get(it.taxPercentage) ?? {
      taxPercentage: it.taxPercentage,
      taxableAmount: 0,
      taxAmount: 0,
    };
    b.taxableAmount += it.itemTotalAmountWithoutTax;
    b.taxAmount += it.taxAmount;
    map.set(it.taxPercentage, b);
  }
  return [...map.values()].sort((a, b) => a.taxPercentage - b.taxPercentage);
}

/**
 * Dựng payload `createOrUpdateInvoiceDraft` / `createInvoiceDraftPreview` (TT78, VND, chưa thanh toán,
 * hình thức TM/CK). Số tiền làm tròn đồng, tổng cộng từ dòng.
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
  const items = input.lines.map(toItem);
  const totalWithoutTax = items.reduce(
    (s, i) => s + i.itemTotalAmountWithoutTax,
    0,
  );
  const totalTax = items.reduce((s, i) => s + i.taxAmount, 0);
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
      ...(cut(input.invoiceNote, 500)
        ? { invoiceNote: cut(input.invoiceNote, 500) }
        : {}),
    },
    buyerInfo: Object.fromEntries(
      Object.entries(buyerInfo).filter(([, v]) => v !== undefined),
    ),
    payments: [{ paymentMethodName: 'TM/CK' }],
    itemInfo: items.map(
      (i) =>
        Object.fromEntries(
          Object.entries(i).filter(([, v]) => v !== undefined),
        ) as unknown as SinvoiceItemInfo,
    ),
    taxBreakdowns: breakdowns(items),
    summarizeInfo: {
      totalAmountWithoutTax: totalWithoutTax,
      totalTaxAmount: totalTax,
      totalAmountWithTax: totalWithoutTax + totalTax,
      totalAmountAfterDiscount: totalWithoutTax,
      discountAmount: 0,
    },
  };
}
