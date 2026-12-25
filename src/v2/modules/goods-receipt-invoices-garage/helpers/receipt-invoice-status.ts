/** Chờ hóa đơn, đã có hóa đơn, không có hóa đơn. */
export const RECEIPT_INVOICE_STATUSES = [
  'PENDING',
  'INVOICED',
  'NO_INVOICE',
] as const;
export type ReceiptInvoiceStatus = (typeof RECEIPT_INVOICE_STATUSES)[number];

const EPS = 0.0005;

export interface ReceiptLineInvoiceState {
  qty: number;
  hasInvoice: boolean | null;
  /** Số đã khớp hóa đơn, gồm cả phần hóa đơn thay thế đang bù. */
  matchedQty: number;
  /** Số kế toán đã chốt không có hóa đơn. */
  noInvoiceQty: number;
}

/** Trạng thái của một dòng. `hasInvoice = false` là dòng khai không có hóa đơn từ lúc nhập. */
export function lineInvoiceStatus(
  line: ReceiptLineInvoiceState,
): ReceiptInvoiceStatus {
  const covered = line.matchedQty + line.noInvoiceQty >= line.qty - EPS;
  if (line.hasInvoice === false) {
    return line.matchedQty > 0 && line.matchedQty >= line.qty - EPS
      ? 'INVOICED'
      : 'NO_INVOICE';
  }
  if (!covered) return 'PENDING';
  return line.matchedQty > 0 ? 'INVOICED' : 'NO_INVOICE';
}

/** Trạng thái của cả phiếu: còn dòng chờ thì là chờ; có dòng đã có hóa đơn thì là đã có. */
export function receiptInvoiceStatus(
  lines: readonly ReceiptInvoiceStatus[],
): ReceiptInvoiceStatus | null {
  if (lines.length === 0) return null;
  if (lines.includes('PENDING')) return 'PENDING';
  return lines.includes('INVOICED') ? 'INVOICED' : 'NO_INVOICE';
}
