/** Key R2 cố định của PDF gốc: tải lại hay tải lên tay đều ghi đè cùng một file. */
export const originalPdfKey = (invoiceId: string) =>
  `invoices/pdf/${invoiceId}.pdf`;

export const isPdfBuffer = (buf: Buffer | null | undefined): buf is Buffer =>
  !!buf && buf.length >= 10 && buf.subarray(0, 4).toString() === '%PDF';

/** `KHMSHDon` trong XML (ký hiệu mẫu số: 1 = HĐ GTGT, 2 = HĐ bán hàng...). */
export function readTemplateDigit(
  xml: string | null | undefined,
): string | null {
  if (!xml) return null;
  const m = xml.match(/<KHMSHDon>\s*([0-9]+)\s*<\/KHMSHDon>/i);
  return m ? m[1] : null;
}

/**
 * Mã mẫu hóa đơn S-Invoice (`templateCode`), dạng `<KHMSHDon>/001`.
 * `SINVOICE_TEMPLATE_CODE` ghi đè khi công ty dùng mẫu khác.
 */
export function sinvoiceTemplateCode(
  xml: string | null | undefined,
  override?: string | null,
): string {
  if (override?.trim()) return override.trim();
  return `${readTemplateDigit(xml) ?? '1'}/001`;
}

/** Số hóa đơn theo cách S-Invoice lưu: ký hiệu + số (ví dụ `C26TGA1853`). */
export const sinvoiceInvoiceNo = (
  serialNo: string | null | undefined,
  invoiceNo: string,
) => `${(serialNo ?? '').trim()}${String(invoiceNo).trim()}`;

/** Chạy `worker` trên từng phần tử với tối đa `limit` việc song song. */
export async function runPool<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const lanes = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++;
        await worker(items[index], index);
      }
    },
  );
  await Promise.all(lanes);
}
