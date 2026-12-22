/** Độ dài cột `item_code` của dòng hàng hóa đơn (bảng V2 và bảng mirror V1 phải bằng nhau). */
export const INVOICE_ITEM_CODE_MAX_LENGTH = 128;

/** Cắt mã hàng theo độ dài cột để một mã quá dài không làm hỏng cả hóa đơn. */
export function capInvoiceItemCode(
  code: string | null | undefined,
): string | null {
  if (code == null) return null;
  // Đếm theo ký tự như Postgres, không cắt đôi ký tự ngoài BMP.
  const chars = Array.from(code);
  return chars.length > INVOICE_ITEM_CODE_MAX_LENGTH
    ? chars.slice(0, INVOICE_ITEM_CODE_MAX_LENGTH).join('')
    : code;
}
