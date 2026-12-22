export interface InvoiceZipNameSource {
  id: string;
  /** YYYY-MM-DD */
  date: string | null;
  serialNo: string | null;
  invoiceNo: string | null;
  totalAmount: string | number | null;
  partnerTaxCode: string | null;
  partnerName: string | null;
}

/** Ký tự đường dẫn, ký tự cấm trên Windows và ký tự điều khiển. */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\\/:"*?<>|\u0000-\u001f]+/g;

const clean = (
  value: string | null,
  fallback: string,
  max: number,
  replacement: string,
): string =>
  (value ?? '')
    .trim()
    .replace(UNSAFE, replacement)
    .replace(/\.{2,}/g, replacement)
    .slice(0, max)
    .replace(/^[.\s]+|[.\s]+$/g, '') || fallback;

const namePart = (value: string | null, fallback: string) =>
  clean(value, fallback, 40, '_').replace(/\s+/g, '_');

/** `{MST} - {Tên đối tác}` */
export const invoiceZipFolder = (invoice: InvoiceZipNameSource): string =>
  `${clean(invoice.partnerTaxCode, 'KhongMST', 40, '-')} - ${clean(invoice.partnerName, 'KhongTen', 50, '-')}`;

/** `{YYYYMMDD}_{Ký hiệu}_{Số HĐ}_{Số tiền}[_{index}].{ext}`, cùng mẫu tên với file ZIP cũ. */
export function invoiceZipFileName(
  invoice: InvoiceZipNameSource,
  ext: string,
  index?: number,
): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(invoice.date ?? '')
    ? invoice.date!.replace(/-/g, '')
    : 'KhongNgay';
  const amount = Math.round(Number(invoice.totalAmount));
  return `${[
    date,
    namePart(invoice.serialNo, 'KhongKyHieu'),
    namePart(invoice.invoiceNo, invoice.id),
    Number.isFinite(amount) ? amount : 0,
  ].join('_')}${index ? `_${index}` : ''}.${ext}`;
}

/** Thêm `_2`, `_3`… khi đường dẫn đã dùng; so không phân biệt hoa thường như Windows. */
export function uniqueZipPath(path: string, used: Set<string>): string {
  const dot = path.lastIndexOf('.');
  let candidate = path;
  for (let n = 2; used.has(candidate.toLowerCase()); n++)
    candidate = `${path.slice(0, dot)}_${n}${path.slice(dot)}`;
  used.add(candidate.toLowerCase());
  return candidate;
}
