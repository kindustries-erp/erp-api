/**
 * Số tiền của một dòng hàng: lấy từ dữ liệu gốc trước, thiếu mới tính.
 * Trường nào phải tính thì ghi vào `computedFields` để màn hình cảnh báo.
 */
export const COMPUTED_LINE_FIELDS = [
  'unitPrice',
  'vatAmount',
  'totalAmount',
] as const;
export type ComputedLineField = (typeof COMPUTED_LINE_FIELDS)[number];

/** Tính chất dòng hàng theo `TChat` của hóa đơn điện tử. */
export type InvoiceLineKind =
  | 'GOODS'
  | 'PROMOTION'
  | 'DISCOUNT'
  | 'NOTE'
  | 'TRANSPORT';

const LINE_KIND_BY_CODE: Record<string, InvoiceLineKind> = {
  '1': 'GOODS',
  '2': 'PROMOTION',
  '3': 'DISCOUNT',
  '4': 'NOTE',
  '5': 'TRANSPORT',
};

/** Nhãn tiền thuế của dòng trong phần mở rộng `TTKhac`, tùy nhà cung cấp hóa đơn. */
const VAT_LABELS = [
  'tiền thuế dòng (tiền thuế gtgt)',
  'vatamount',
  'vatamountoc',
  'hilo-tienthue',
  'tiền thuế',
  'taxamount',
  'tthue',
];

/**
 * Nhãn thành tiền sau thuế. `Amount` có nơi là tiền trước thuế, nên giá trị chỉ được nhận
 * khi khớp trước thuế + thuế.
 */
const TOTAL_LABELS = [
  'thành tiền thanh toán của hàng hóa',
  'amountaftertax',
  'hilo-tongtien',
  'thành tiền có thuế',
  'thtcthue',
  'amount',
];

/** Sai số làm tròn cho phép khi so thành tiền (đồng). */
const ROUNDING_TOLERANCE = 2;

export interface InvoiceLineSource {
  quantity?: number | null;
  unitPrice?: number | null;
  preVatAmount?: number | null;
  /** 8 hoặc 0.08. */
  vatRate?: number | null;
  /** Thuế suất nguyên văn, ví dụ `8%`, `KCT`. */
  vatRateText?: string | null;
  /** Để trống hoặc 0 đều coi là thiếu nếu dòng có thuế suất và tiền trước thuế. */
  vatAmount?: number | null;
  totalAmount?: number | null;
  discountAmount?: number | null;
  /** Mã `TChat`. */
  kindCode?: string | number | null;
  /** Phần mở rộng `TTKhac`: tên trường → giá trị. */
  extras?: Record<string, string>;
}

/** Nguồn số liệu của dòng, lưu trong `extra_data` của dòng hàng. */
export interface InvoiceLineOrigin {
  computedFields: ComputedLineField[];
  lineKind?: InvoiceLineKind;
  vatRateLabel?: string;
}

export interface ResolvedLineAmounts extends InvoiceLineOrigin {
  unitPrice: number | null;
  preVatAmount: number;
  vatAmount: number;
  discountAmount: number;
  totalAmount: number;
}

export function resolveInvoiceLineAmounts(
  source: InvoiceLineSource,
): ResolvedLineAmounts {
  const computedFields: ComputedLineField[] = [];
  const preVatAmount = source.preVatAmount ?? 0;
  const discountAmount = source.discountAmount ?? 0;
  const net = netOfDiscount(source, preVatAmount, discountAmount);
  const rate = toRateFraction(source.vatRate);
  const extras = normalizeLabels(source.extras);

  let unitPrice = source.unitPrice ?? null;
  if (!unitPrice && source.quantity && preVatAmount) {
    unitPrice = round2((net + discountAmount) / source.quantity);
    computedFields.push('unitPrice');
  }

  // Có nhà cung cấp ghi thuế dòng bằng 0 dù thuế suất 8% và đầu hóa đơn có thuế:
  // số 0 chỉ là số gốc khi dòng thật sự không chịu thuế.
  let vatAmount = source.vatAmount || pickNumber(extras, VAT_LABELS);
  if (!vatAmount) {
    vatAmount = Math.round(net * rate);
    if (vatAmount) computedFields.push('vatAmount');
  }

  const expected = net + vatAmount;
  let totalAmount = source.totalAmount || pickMatchingTotal(extras, expected);
  if (!totalAmount) {
    totalAmount = round2(expected);
    if (totalAmount) computedFields.push('totalAmount');
  }

  return {
    unitPrice,
    preVatAmount,
    vatAmount,
    discountAmount,
    totalAmount,
    computedFields,
    lineKind: LINE_KIND_BY_CODE[String(source.kindCode ?? '').trim()],
    vatRateLabel: toTextRateLabel(source.vatRateText),
  };
}

/** Phần `extra_data` cần lưu cho dòng. Có `computedFields` nghĩa là đã biết nguồn số liệu. */
export function toLineOriginExtra(
  origin: InvoiceLineOrigin,
): Record<string, unknown> {
  return {
    computedFields: origin.computedFields,
    ...(origin.lineKind ? { lineKind: origin.lineKind } : {}),
    ...(origin.vatRateLabel ? { vatRateLabel: origin.vatRateLabel } : {}),
  };
}

/** Thay phần nguồn số liệu bằng dữ liệu mới, giữ mọi key khác của `extra_data`. */
export function mergeLineOriginExtra(
  stored: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const kept = { ...stored };
  for (const key of ['computedFields', 'lineKind', 'vatRateLabel']) {
    delete kept[key];
  }
  return { ...kept, ...next };
}

/** Đọc nguồn số liệu từ `extra_data`; `null` khi dòng lưu trước khi có thông tin này. */
export function readLineOrigin(
  extraData: Record<string, unknown> | null | undefined,
): InvoiceLineOrigin | null {
  const fields = extraData?.computedFields;
  if (!Array.isArray(fields)) return null;
  const kind = extraData?.lineKind as InvoiceLineKind;
  const label = extraData?.vatRateLabel;
  return {
    computedFields: COMPUTED_LINE_FIELDS.filter((f) => fields.includes(f)),
    lineKind: Object.values(LINE_KIND_BY_CODE).includes(kind)
      ? kind
      : undefined,
    vatRateLabel: typeof label === 'string' ? label : undefined,
  };
}

/**
 * Tiền trước thuế sau chiết khấu. Hầu hết hóa đơn đã trừ chiết khấu trong `ThTien`;
 * chỉ trừ thêm khi SL × đơn giá cho thấy `ThTien` còn nguyên giá.
 */
function netOfDiscount(
  source: InvoiceLineSource,
  preVatAmount: number,
  discountAmount: number,
): number {
  if (!discountAmount || !source.quantity || !source.unitPrice) {
    return preVatAmount;
  }
  const gross = source.quantity * source.unitPrice;
  return Math.abs(gross - preVatAmount) <= ROUNDING_TOLERANCE
    ? preVatAmount - discountAmount
    : preVatAmount;
}

function toRateFraction(rate: number | null | undefined): number {
  if (!rate || rate < 0) return 0;
  return rate > 1 ? rate / 100 : rate;
}

/** Chỉ giữ nhãn chữ (`KCT`, `KKKNT`...); `8%` đã có trong cột thuế suất. */
function toTextRateLabel(text: string | null | undefined): string | undefined {
  const label = text?.trim();
  return label && /\p{L}/u.test(label) ? label : undefined;
}

function normalizeLabels(
  extras: Record<string, string> | undefined,
): Map<string, string> {
  return new Map(
    Object.entries(extras ?? {}).map(([label, value]) => [
      label.normalize('NFC').trim().toLowerCase(),
      value,
    ]),
  );
}

function pickNumber(
  extras: Map<string, string>,
  labels: string[],
): number | null {
  for (const label of labels) {
    const value = parseAmount(extras.get(label));
    if (value != null) return value;
  }
  return null;
}

function pickMatchingTotal(
  extras: Map<string, string>,
  expected: number,
): number | null {
  for (const label of TOTAL_LABELS) {
    const value = parseAmount(extras.get(label));
    if (value != null && Math.abs(value - expected) <= ROUNDING_TOLERANCE) {
      return value;
    }
  }
  return null;
}

function parseAmount(raw: string | undefined): number | null {
  const text = raw?.replace(/[,\s]/g, '');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
