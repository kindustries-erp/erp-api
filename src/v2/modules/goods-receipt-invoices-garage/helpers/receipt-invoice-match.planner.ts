/** Lệch đơn giá trước thuế tối đa để tự khớp. */
export const AUTO_MATCH_PRICE_TOLERANCE = 0.01;
const EPS = 0.0005;

/** Dòng hóa đơn mua đã có mã hàng, còn hiệu lực. */
export interface OpenInvoiceLine {
  linkId: string;
  invoiceId: string;
  itemCode: string;
  /** Số lượng của dòng, và phần chưa khớp phiếu nhập nào. */
  qty: number;
  openQty: number;
  unitPrice: number;
  taxCode: string | null;
  /** Các đơn mua đã gắn hóa đơn này. */
  orderIds: string[];
}

/** Dòng phiếu nhập đã ghi sổ, đang chờ hóa đơn. */
export interface OpenReceiptLine {
  lineId: string;
  receiptId: string;
  itemCode: string;
  qty: number;
  openQty: number;
  unitCost: number;
  taxCode: string | null;
  orderId: string | null;
  /** Hóa đơn đã gắn vào đơn mua của phiếu. */
  orderInvoiceId: string | null;
}

export interface ReceiptInvoicePair {
  linkId: string;
  invoiceId: string;
  lineId: string;
  qty: number;
}

/** `linkId|lineId`: cặp kế toán đã gỡ, không tự khớp lại. */
export const pairKey = (linkId: string, lineId: string): string =>
  `${linkId}|${lineId}`;

const sameQty = (a: number, b: number) => Math.abs(a - b) < EPS;

/** Đơn giá hóa đơn lệch bao nhiêu so với đơn giá phiếu nhập (0.04 là cao hơn 4%); phiếu giá 0 thì `null`. */
export function priceDiffRatio(
  invoicePrice: number,
  receiptCost: number,
): number | null {
  if (!(receiptCost > 0)) return null;
  return (invoicePrice - receiptCost) / receiptCost;
}

/** Hóa đơn và phiếu nhập cùng đơn mua, hoặc cùng mã số thuế khi chưa bên nào gắn đơn. */
function sameDeal(invoice: OpenInvoiceLine, receipt: OpenReceiptLine): boolean {
  if (receipt.orderInvoiceId)
    return receipt.orderInvoiceId === invoice.invoiceId;
  if (invoice.orderIds.length > 0) {
    return !!receipt.orderId && invoice.orderIds.includes(receipt.orderId);
  }
  return !!invoice.taxCode && invoice.taxCode === receipt.taxCode;
}

/** Một cặp đủ rõ để tự khớp, chưa xét có cặp khác cũng đủ rõ hay không. */
export function isClearPair(
  invoice: OpenInvoiceLine,
  receipt: OpenReceiptLine,
): boolean {
  if (invoice.itemCode.toUpperCase() !== receipt.itemCode.toUpperCase()) {
    return false;
  }
  // Dòng đã khớp dở là việc của kế toán.
  if (!(invoice.qty > 0) || !sameQty(invoice.openQty, invoice.qty))
    return false;
  if (!sameQty(receipt.openQty, receipt.qty)) return false;
  if (!sameQty(invoice.qty, receipt.qty)) return false;
  const diff = priceDiffRatio(invoice.unitPrice, receipt.unitCost);
  if (diff === null || Math.abs(diff) > AUTO_MATCH_PRICE_TOLERANCE + 1e-9) {
    return false;
  }
  return sameDeal(invoice, receipt);
}

/**
 * Các cặp được tự khớp: đủ rõ và là lựa chọn duy nhất ở cả hai phía. Dòng hóa đơn hợp với hai phiếu, hoặc hai dòng
 * hóa đơn cùng hợp một phiếu, thì không cặp nào được chọn. Cặp kế toán đã gỡ vẫn tính khi xét duy nhất, vì nó cho
 * thấy trường hợp này cần người quyết.
 */
export function planAutoMatches(
  invoices: OpenInvoiceLine[],
  receipts: OpenReceiptLine[],
  removed: ReadonlySet<string> = new Set(),
): ReceiptInvoicePair[] {
  const receiptsByItem = new Map<string, OpenReceiptLine[]>();
  for (const receipt of receipts) {
    const key = receipt.itemCode.toUpperCase();
    receiptsByItem.set(key, [...(receiptsByItem.get(key) ?? []), receipt]);
  }
  const pairs: ReceiptInvoicePair[] = [];
  const perLink = new Map<string, number>();
  const perLine = new Map<string, number>();
  for (const invoice of invoices) {
    for (const receipt of receiptsByItem.get(invoice.itemCode.toUpperCase()) ??
      []) {
      if (!isClearPair(invoice, receipt)) continue;
      pairs.push({
        linkId: invoice.linkId,
        invoiceId: invoice.invoiceId,
        lineId: receipt.lineId,
        qty: receipt.qty,
      });
      perLink.set(invoice.linkId, (perLink.get(invoice.linkId) ?? 0) + 1);
      perLine.set(receipt.lineId, (perLine.get(receipt.lineId) ?? 0) + 1);
    }
  }
  return pairs.filter(
    (pair) =>
      perLink.get(pair.linkId) === 1 &&
      perLine.get(pair.lineId) === 1 &&
      !removed.has(pairKey(pair.linkId, pair.lineId)),
  );
}

const groupBy = <T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return groups;
};

/** Xếp mọi món của phiếu vào các dòng riêng của một hóa đơn; thiếu một món thì `null`. */
function fitWhole(
  receipt: OpenReceiptLine[],
  invoice: OpenInvoiceLine[],
): ReceiptInvoicePair[] | null {
  const used = new Set<string>();
  const pairs: ReceiptInvoicePair[] = [];
  for (const line of receipt) {
    const found = invoice.find(
      (row) => !used.has(row.linkId) && isClearPair(row, line),
    );
    if (!found) return null;
    used.add(found.linkId);
    pairs.push({
      linkId: found.linkId,
      invoiceId: found.invoiceId,
      lineId: line.lineId,
      qty: line.qty,
    });
  }
  return pairs;
}

/**
 * Xét cả chứng từ, cho các món mà từng dòng riêng lẻ có nhiều cặp hợp. Phiếu được khớp khi có từ hai món trở lên, mọi
 * món đang chờ đều hợp với đúng một hóa đơn, và hóa đơn đó không hợp trọn phiếu nào khác. Mỗi phần tử trả về là các
 * cặp của một phiếu, phải lưu cùng nhau.
 *
 * `receipts` và `invoices` phải đủ dòng của từng chứng từ. `codes` là các mã đã nạp đủ hai phía; phiếu có món ngoài
 * danh sách này chỉ dùng để xét trùng, không được khớp. Bỏ trống là đã nạp toàn bộ.
 */
export function planDocumentMatches(
  invoices: OpenInvoiceLine[],
  receipts: OpenReceiptLine[],
  removed: ReadonlySet<string> = new Set(),
  codes?: ReadonlySet<string>,
): ReceiptInvoicePair[][] {
  const byInvoice = groupBy(invoices, (row) => row.invoiceId);
  const byItem = groupBy(invoices, (row) => row.itemCode.toUpperCase());
  const fits: { lines: OpenReceiptLine[]; pairs: ReceiptInvoicePair[] }[] = [];
  const perInvoice = new Map<string, number>();
  const perReceipt = new Map<string, number>();
  for (const [receiptId, lines] of groupBy(receipts, (r) => r.receiptId)) {
    // Hóa đơn hợp trọn phiếu thì phải có mã của món đầu tiên.
    const invoiceIds = new Set(
      (byItem.get(lines[0].itemCode.toUpperCase()) ?? []).map(
        (row) => row.invoiceId,
      ),
    );
    for (const invoiceId of invoiceIds) {
      const pairs = fitWhole(lines, byInvoice.get(invoiceId)!);
      if (!pairs) continue;
      fits.push({ lines, pairs });
      perInvoice.set(invoiceId, (perInvoice.get(invoiceId) ?? 0) + 1);
      perReceipt.set(receiptId, (perReceipt.get(receiptId) ?? 0) + 1);
    }
  }
  return fits
    .filter(
      ({ lines, pairs }) =>
        lines.length > 1 &&
        perInvoice.get(pairs[0].invoiceId) === 1 &&
        perReceipt.get(lines[0].receiptId) === 1 &&
        lines.every((l) => !codes || codes.has(l.itemCode.toUpperCase())) &&
        pairs.every((p) => !removed.has(pairKey(p.linkId, p.lineId))),
    )
    .map(({ pairs }) => pairs);
}
