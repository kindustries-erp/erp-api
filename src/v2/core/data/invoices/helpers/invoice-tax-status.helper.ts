import { BadRequestException } from '@nestjs/common';

/** Mã `tax_invoice_status` (cùng mã `tthai` của cổng thuế). */
export const TAX_INVOICE_STATUS = {
  NEW: 1,
  REPLACEMENT: 2,
  ADJUSTMENT: 3,
  REPLACED: 4,
  ADJUSTED: 5,
  CANCELLED: 6,
} as const;

/** Hóa đơn bị thay thế hoặc bị hủy không còn hiệu lực, không được thêm hay tăng cấn trừ. */
export const NETOFF_BLOCKED_TAX_STATUSES: readonly number[] = [
  TAX_INVOICE_STATUS.REPLACED,
  TAX_INVOICE_STATUS.CANCELLED,
];

/** Bị thay thế hoặc bị hủy: vẫn hiển thị nhưng không cộng vào tổng. */
export const UNCOUNTED_TAX_STATUSES: readonly number[] = [
  TAX_INVOICE_STATUS.REPLACED,
  TAX_INVOICE_STATUS.CANCELLED,
];

export function isCountedTaxStatus(status: number | null | undefined): boolean {
  return status == null || !UNCOUNTED_TAX_STATUSES.includes(Number(status));
}

/** Điều kiện SQL tương ứng `isCountedTaxStatus`. `column` là tên cột trong code, không lấy từ input. */
export const countedTaxStatusSql = (column: string): string =>
  `COALESCE(${column}, 0) NOT IN (${UNCOUNTED_TAX_STATUSES.join(', ')})`;

/** Trạng thái của hóa đơn nhập từ XML: nhắc "thay thế" → 2, "điều chỉnh" → 3, còn lại 1. */
export function resolveImportedTaxInvoiceStatus(
  rawSource: string | null | undefined,
  relatedNote: string | null | undefined,
): number {
  const note = relatedNote?.toLowerCase() ?? '';
  if (rawSource?.includes('REPLACE') || note.includes('thay thế'))
    return TAX_INVOICE_STATUS.REPLACEMENT;
  if (rawSource?.includes('ADJUST') || note.includes('điều chỉnh'))
    return TAX_INVOICE_STATUS.ADJUSTMENT;
  return TAX_INVOICE_STATUS.NEW;
}

/**
 * Chặn thêm hoặc tăng cấn trừ vào hóa đơn bị thay thế/bị hủy. Giảm hoặc gỡ cấn trừ vẫn được phép
 * để dọn dữ liệu cũ.
 */
export function assertNetoffChangeAllowed(
  taxInvoiceStatus: number | null | undefined,
  previousAmount: number,
  nextAmount: number,
  invoiceLabel = '',
): void {
  if (
    taxInvoiceStatus != null &&
    NETOFF_BLOCKED_TAX_STATUSES.includes(Number(taxInvoiceStatus)) &&
    nextAmount > previousAmount + 0.005
  ) {
    const why =
      Number(taxInvoiceStatus) === TAX_INVOICE_STATUS.REPLACED
        ? 'đã bị thay thế'
        : 'đã bị hủy';
    throw new BadRequestException(
      `Hóa đơn ${invoiceLabel}${why}, không cấn trừ thêm. Hãy cấn trừ vào hóa đơn thay thế.`.replace(
        '  ',
        ' ',
      ),
    );
  }
}
