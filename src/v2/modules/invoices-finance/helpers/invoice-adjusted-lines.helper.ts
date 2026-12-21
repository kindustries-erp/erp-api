/** Một dòng hàng đã đủ số (số thiếu đã được tính khi đọc), tiền theo số hiển thị trên màn hình. */
export interface AdjustableLine {
  id: string;
  description?: string;
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  preVatAmount: number;
  totalAmount: number;
  lineKind?: string;
}

/** Hóa đơn điều chỉnh đã ghép, kèm các dòng của nó. */
export interface LinkedAdjustment {
  invoiceId: string;
  invoiceNo: string;
  serialNo?: string;
  invoiceDate: string;
  totalAmount: number;
  lines: AdjustableLine[];
}

/** Phần một dòng điều chỉnh làm đổi dòng hàng gốc. */
export interface LineChange {
  quantity: number;
  preVatAmount: number;
  totalAmount: number;
}

export interface AdjustedLine {
  lineId: string;
  /** Không có điều chỉnh thì các số điều chỉnh là 0. */
  adjustment: LineChange;
  effective: LineChange;
}

export interface UnmatchedAdjustmentLine extends LineChange {
  id: string;
  invoiceId: string;
  invoiceNo: string;
  description?: string;
  unit?: string;
}

export interface AdjustmentSource {
  invoiceId: string;
  invoiceNo: string;
  serialNo?: string;
  invoiceDate: string;
  totalAmount: number;
  /** Phần của tổng hóa đơn điều chỉnh không có trên dòng hàng nào, vd. hóa đơn chỉ ghi nội dung. */
  unspecifiedAmount: number;
}

export interface AdjustedLines {
  lines: AdjustedLine[];
  unmatched: UnmatchedAdjustmentLine[];
  adjustments: AdjustmentSource[];
}

/** "Điều chỉnh giảm số lượng, giảm đơn giá của hàng hóa dịch vụ: <tên hàng>". */
const ADJUSTMENT_PREFIX =
  /^\s*(điều\s*chỉnh\s+(?:tăng|giảm)[^:]*?h[àa]ng\s*h(?:óa|oá|oa)[^:]*):\s*/iu;

/** Sai số làm tròn khi so tổng các dòng với tổng hóa đơn. */
const ROUNDING = 2;

const round = (value: number, digits: number): number => {
  const scale = 10 ** digits;
  const rounded = Math.round(value * scale) / scale;
  return rounded === 0 ? 0 : rounded;
};
const money = (value: number) => round(value, 2);

/** Tách câu điều chỉnh đứng đầu và tên hàng. */
export function splitAdjustmentText(text: string | undefined): {
  action: string;
  item: string;
} {
  const value = (text ?? '').normalize('NFC');
  const prefix = ADJUSTMENT_PREFIX.exec(value);
  return prefix
    ? {
        action: prefix[1].toLowerCase(),
        item: value.slice(prefix[0].length).trim(),
      }
    : { action: '', item: value.trim() };
}

const nameKey = (text: string | undefined): string =>
  splitAdjustmentText(text)
    .item.toLowerCase()
    .replace(/[\s.,;:_-]+/g, ' ')
    .trim();
const unitKey = (unit: string | undefined): string =>
  (unit ?? '').normalize('NFC').trim().toLowerCase();

/** Tiền có dấu: dòng chiết khấu ghi số dương nhưng làm giảm hóa đơn. */
const signed = (line: AdjustableLine): LineChange => {
  const sign = (value: number) =>
    line.lineKind === 'DISCOUNT' ? -Math.abs(value) : value;
  return {
    quantity: line.quantity ?? 0,
    preVatAmount: sign(line.preVatAmount),
    totalAmount: sign(line.totalAmount),
  };
};

/**
 * Số lượng thay đổi của một dòng điều chỉnh. "Giảm đơn giá" vẫn ghi số lượng dương của dòng gốc nên
 * không được cộng. Dòng không nêu loại điều chỉnh: số âm là giảm số lượng; số dương chỉ tính khi
 * đơn giá bằng đơn giá dòng gốc, còn lại coi là điều chỉnh giá.
 */
export function quantityChange(
  line: AdjustableLine,
  original?: AdjustableLine,
): number {
  const quantity = line.quantity ?? 0;
  const { action } = splitAdjustmentText(line.description);
  if (action) {
    if (/giảm\s+số\s+lượng/u.test(action)) return -Math.abs(quantity);
    if (/tăng\s+số\s+lượng/u.test(action)) return Math.abs(quantity);
    return 0;
  }
  if (quantity <= 0) return quantity;
  if (line.preVatAmount <= 0) return 0;
  if (!original) return quantity;
  return Math.abs((line.unitPrice ?? 0) - (original.unitPrice ?? 0)) < 0.01
    ? quantity
    : 0;
}

/**
 * Dòng gốc của một dòng điều chỉnh: cùng tên hàng. Có nhiều dòng cùng tên thì ưu tiên cùng ĐVT, dòng chưa
 * được hóa đơn này điều chỉnh, rồi dòng có số tiền đủ cho phần giảm.
 */
function findOriginalLine(
  line: AdjustableLine,
  originals: AdjustableLine[],
  touched: ReadonlySet<string>,
): AdjustableLine | undefined {
  const name = nameKey(line.description);
  if (!name) return undefined;
  const score = (candidate: AdjustableLine): number =>
    (unitKey(candidate.unit) === unitKey(line.unit) ? 4 : 0) +
    (touched.has(candidate.id) ? 0 : 2) +
    (Math.abs(candidate.preVatAmount) + ROUNDING >= Math.abs(line.preVatAmount)
      ? 1
      : 0);
  return originals
    .filter((candidate) => nameKey(candidate.description) === name)
    .reduce<
      AdjustableLine | undefined
    >((best, candidate) => (!best || score(candidate) > score(best) ? candidate : best), undefined);
}

/** Cộng các hóa đơn điều chỉnh đã ghép vào từng dòng hàng của hóa đơn gốc. Hàm thuần. */
export function buildAdjustedLines(
  originals: AdjustableLine[],
  adjustments: LinkedAdjustment[],
): AdjustedLines {
  const changes = new Map<string, LineChange>();
  const unmatched: UnmatchedAdjustmentLine[] = [];
  const sources: AdjustmentSource[] = [];

  for (const invoice of adjustments) {
    const touched = new Set<string>();
    let specified = 0;
    for (const line of invoice.lines) {
      const amount = signed(line);
      const original = findOriginalLine(line, originals, touched);
      const quantity = quantityChange(line, original);
      // Dòng ghi chú không có tiền và số lượng thì không điều chỉnh gì.
      if (!quantity && !amount.preVatAmount && !amount.totalAmount) continue;
      specified += amount.totalAmount;
      if (!original) {
        const { invoiceId, invoiceNo } = invoice;
        const { id, unit } = line;
        unmatched.push({
          id,
          invoiceId,
          invoiceNo,
          description: splitAdjustmentText(line.description).item || undefined,
          unit,
          ...amount,
          quantity,
        });
        continue;
      }
      touched.add(original.id);
      const before = changes.get(original.id);
      changes.set(original.id, {
        quantity: (before?.quantity ?? 0) + quantity,
        preVatAmount: (before?.preVatAmount ?? 0) + amount.preVatAmount,
        totalAmount: (before?.totalAmount ?? 0) + amount.totalAmount,
      });
    }
    const rest = money(invoice.totalAmount - specified);
    const tolerance = Math.max(ROUNDING, invoice.lines.length / 2);
    const { lines: _lines, ...source } = invoice;
    sources.push({
      ...source,
      unspecifiedAmount: Math.abs(rest) <= tolerance ? 0 : rest,
    });
  }

  const lines = originals.map((line) => {
    const base = signed(line);
    const change = changes.get(line.id);
    const adjustment: LineChange = {
      quantity: round(change?.quantity ?? 0, 4),
      preVatAmount: money(change?.preVatAmount ?? 0),
      totalAmount: money(change?.totalAmount ?? 0),
    };
    return {
      lineId: line.id,
      adjustment,
      effective: {
        quantity: round(base.quantity + adjustment.quantity, 4),
        preVatAmount: money(base.preVatAmount + adjustment.preVatAmount),
        totalAmount: money(base.totalAmount + adjustment.totalAmount),
      },
    };
  });
  return { lines, unmatched, adjustments: sources };
}
