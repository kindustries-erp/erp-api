export const SINVOICE_PORTAL_URL = 'https://vinvoice.viettel.vn/';

const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

/** Ngày theo giờ Việt Nam, `yyyy-MM-dd`. */
export const vnDateOf = (at: Date): string =>
  new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

/** Link mở thẳng màn hình sửa của một nháp; `invoiceId` là id nội bộ của SInvoice. */
export const einvoiceDraftEditUrl = (invoiceId: string): string =>
  new URL(
    `invoice-management/${encodeURIComponent(invoiceId)}/invoice-draft-update`,
    SINVOICE_PORTAL_URL,
  ).toString();

/**
 * Link tới "Danh sách hóa đơn chưa phát hành" đã lọc theo ngày tạo (giờ Việt Nam), MST người bán và MST
 * người mua, dùng khi cần xóa nháp hoặc chưa có id nháp. Màn hình này không lọc được theo mã giao dịch.
 * Không gửi `supplierId`: đó là id nội bộ của SInvoice, khác nhau theo từng tài khoản.
 */
export function einvoiceDraftPortalUrl(draft: {
  createdAt: Date;
  supplierTaxCode: string;
  buyerTaxCode: string | null;
}): string {
  const vnDay = Math.floor((draft.createdAt.getTime() + VN_OFFSET_MS) / DAY_MS);
  const from = vnDay * DAY_MS - VN_OFFSET_MS;
  const url = new URL('invoice-management/invoice-draft', SINVOICE_PORTAL_URL);
  const params: Record<string, string> = {
    page: '1',
    size: '10',
    sort: 'id,desc',
    'createdDate.greaterThanOrEqual': new Date(from).toISOString(),
    'createdDate.lessThanOrEqual': new Date(from + DAY_MS - 1000).toISOString(),
    'invoiceStatus.equals': '0',
    'taxCode.equals': draft.supplierTaxCode,
    'invoiceTypeId.notEquals': '52',
  };
  if (draft.buyerTaxCode) params['buyerTaxCode.equals'] = draft.buyerTaxCode;
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}
