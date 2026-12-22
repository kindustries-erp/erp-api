import type { SinvoiceLookupItem } from '../sinvoice.types';

const text = (v: string | null | undefined) => v?.trim() || null;

/**
 * Mã giao dịch gửi Viettel (≤ 36 ký tự, ≥ 10): mã chứng từ + bên mua + lần thử + đuôi ngẫu nhiên, vì Viettel
 * không cho dùng lại mã và nhiều DB (staging, production) có thể cùng một tài khoản SInvoice.
 */
export function einvoiceTransactionUuid(
  documentCode: string,
  roleCode: string,
  attempt: number,
  random: string,
): string {
  const tail = `-${roleCode}${attempt}-${random
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 6)}`;
  const head = documentCode
    .replace(/[^a-zA-Z0-9-]/g, '')
    .slice(0, 36 - tail.length);
  return `${head}${tail}`.padEnd(10, '0');
}

export type EinvoiceLookupState =
  | { kind: 'MISSING' }
  | { kind: 'DRAFT' }
  | {
      kind: 'ISSUED';
      invoiceNo: string;
      reservationCode: string | null;
      issuedAt: Date | null;
    };

/**
 * Đọc kết quả tra theo mã giao dịch. Rỗng = nháp không còn trên SInvoice (đã xóa). Nháp có `status` chứa
 * "nháp" và `invoiceNo` chỉ là ký hiệu; đã phát hành thì `invoiceNo` = ký hiệu + số.
 */
export function readEinvoiceLookup(
  items: ReadonlyArray<SinvoiceLookupItem>,
  invoiceSeries: string,
): EinvoiceLookupState {
  const it = items[0];
  if (!it) return { kind: 'MISSING' };
  const no = text(it.invoiceNo);
  const isDraft = /nháp/i.test(it.status ?? '');
  if (isDraft || !no || no === invoiceSeries) return { kind: 'DRAFT' };
  return {
    kind: 'ISSUED',
    invoiceNo: no,
    reservationCode: text(it.reservationCode),
    issuedAt: it.issueDate ? new Date(it.issueDate) : null,
  };
}
