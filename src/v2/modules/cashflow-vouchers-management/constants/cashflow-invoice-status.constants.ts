/**
 * Trạng thái hóa đơn của dòng tiền V2 (cột `invoice_status`):
 * `HAS` có hóa đơn (Y=1), `NONE` chốt không có (Y=0), `PENDING` chưa có nhưng sẽ có (Y=1, ghi trả trước 331/131).
 * `null` là chưa khai: phần chưa cấn theo Loại sổ của TK tiền.
 */
export const CASHFLOW_INVOICE_STATUSES = ['HAS', 'NONE', 'PENDING'] as const;

export type CashflowInvoiceStatus = (typeof CASHFLOW_INVOICE_STATUSES)[number];

/** Giá trị `has_invoice` cũ giữ đồng bộ để tương thích: Chưa có HĐ tính như có (Y=1). */
export const hasInvoiceOf = (
  status: CashflowInvoiceStatus | null | undefined,
): boolean | null => (status == null ? null : status !== 'NONE');

/** Client cũ chỉ gửi `hasInvoice`: đổi sang trạng thái tương ứng. */
export const invoiceStatusFromHasInvoice = (
  hasInvoice: boolean | null | undefined,
): CashflowInvoiceStatus | null =>
  hasInvoice == null ? null : hasInvoice ? 'HAS' : 'NONE';
