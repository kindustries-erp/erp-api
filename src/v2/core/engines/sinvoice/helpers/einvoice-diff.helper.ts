import type { SinvoiceInvoicePayload } from '../sinvoice.types';

/** JSON với key đã sắp xếp: payload đọc lại từ `jsonb` có thứ tự key khác lúc gửi. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => [k, canonical(v)]),
  );
}

const contentOf = (p: SinvoiceInvoicePayload) =>
  JSON.stringify(
    canonical([p.buyerInfo, p.itemInfo, p.taxBreakdowns, p.summarizeInfo]),
  );

/**
 * Nội dung hóa đơn theo chứng từ hiện tại có khác nháp đã gửi không: người mua, dòng hàng, thuế, tổng tiền.
 * Bỏ qua mã giao dịch và mẫu/ký hiệu. `null` khi thiếu một bên nên không so được.
 */
export function einvoiceContentChanged(
  sent: SinvoiceInvoicePayload | null | undefined,
  current: SinvoiceInvoicePayload | null | undefined,
): boolean | null {
  if (!sent || !current) return null;
  return contentOf(sent) !== contentOf(current);
}
