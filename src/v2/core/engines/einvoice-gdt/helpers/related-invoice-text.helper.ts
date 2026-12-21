export interface RelatedInvoiceRef {
  invoiceNo: string;
  serialNo: string;
}

/** "Hóa đơn thay thế/điều chỉnh ... ký hiệu X ... số N"; phải bắt đầu bằng "hóa đơn" để không bắt nhầm tên hàng "thay thế ...". */
const SERIAL_FIRST =
  /h[óo]a\s+đơn\s+(?:điều\s+chỉnh|thay\s+thế).*?ký\s+hiệu[:\s]*([A-Z0-9/]+).*?số[:\s]*(\d+)/iu;
const NUMBER_FIRST =
  /h[óo]a\s+đơn\s+(?:điều\s+chỉnh|thay\s+thế).*?số[:\s]*(\d+).*?ký\s+hiệu[:\s]*([A-Z0-9/]+)/iu;

/**
 * Số và ký hiệu hóa đơn gốc nêu trong ghi chú hoặc diễn giải dòng hàng.
 * Chỉ nhận khi câu có đủ cả hai; mỗi đoạn được xét riêng, đoạn đầu tiên khớp thắng.
 */
export function findRelatedInvoiceInTexts(
  texts: (string | null | undefined)[],
): RelatedInvoiceRef | null {
  for (const raw of texts) {
    const text = raw?.normalize('NFC');
    if (!text) continue;
    const serialFirst = SERIAL_FIRST.exec(text);
    if (serialFirst)
      return { serialNo: serialFirst[1], invoiceNo: serialFirst[2] };
    const numberFirst = NUMBER_FIRST.exec(text);
    if (numberFirst)
      return { invoiceNo: numberFirst[1], serialNo: numberFirst[2] };
  }
  return null;
}
