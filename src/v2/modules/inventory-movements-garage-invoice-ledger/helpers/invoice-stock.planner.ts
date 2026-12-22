import {
  isCountedTaxStatus,
  TAX_INVOICE_STATUS,
} from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

/** Một liên kết dòng hóa đơn nhìn từ planner. */
export interface InvoiceStockLinkState {
  id: string;
  status: string;
  itemCode: string | null;
  qty: number | string;
}

export interface InvoiceStockPlanInput {
  direction: string;
  /** `yyyy-MM-dd` hoặc Date. */
  invoiceDate: string | Date;
  taxInvoiceStatus: number | null;
  invoiceDeleted?: boolean;
  /** Ngày bật kho hóa đơn; null là tắt. */
  enabledFrom: Date | null;
  links: InvoiceStockLinkState[];
}

export interface InvoiceStockStep {
  linkId: string;
  action: 'POST' | 'REVERSE';
}

export interface InvoiceStockPlan {
  /** Hóa đơn có được ghi vào kho hóa đơn không. */
  eligible: boolean;
  steps: InvoiceStockStep[];
}

/** Đọc `GARAGE_INVOICE_STOCK_FROM` (ngày ISO). Trống hoặc sai định dạng thì tắt. */
export function parseInvoiceStockFrom(
  raw: string | null | undefined,
): Date | null {
  const text = raw?.trim();
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Hóa đơn còn hiệu lực với kho hóa đơn: chiều mua hoặc bán, chưa xóa, không bị thay thế, không bị hủy và
 * không phải hóa đơn điều chỉnh (dòng của hóa đơn điều chỉnh là phần chênh lệch, không phải số lượng hàng).
 * Không phụ thuộc công tắc: dùng để quyết định có phải đảo số đã ghi hay không.
 */
export function isInvoiceStockValid(
  input: Pick<
    InvoiceStockPlanInput,
    'direction' | 'taxInvoiceStatus' | 'invoiceDeleted'
  >,
): boolean {
  if (input.invoiceDeleted) return false;
  if (input.direction !== 'IN' && input.direction !== 'OUT') return false;
  if (!isCountedTaxStatus(input.taxInvoiceStatus)) return false;
  return Number(input.taxInvoiceStatus) !== TAX_INVOICE_STATUS.ADJUSTMENT;
}

/** Hóa đơn được ghi mới vào kho hóa đơn khi còn hiệu lực, tính năng bật và ngày hóa đơn từ ngày bật. */
export function isInvoiceStockEligible(
  input: Omit<InvoiceStockPlanInput, 'links'>,
): boolean {
  if (!input.enabledFrom || !isInvoiceStockValid(input)) return false;
  const date = new Date(input.invoiceDate);
  return !Number.isNaN(date.getTime()) && date >= input.enabledFrom;
}

const byItemCode = (a: { itemCode: string }, b: { itemCode: string }) =>
  a.itemCode < b.itemCode ? -1 : a.itemCode > b.itemCode ? 1 : 0;

/**
 * Việc cần làm để sổ kho hóa đơn khớp với hóa đơn. Idempotent: liên kết đã ghi sổ của hóa đơn còn hiệu lực
 * không sinh bước nào. Chỉ hóa đơn hết hiệu lực (xóa, bị thay thế, bị hủy) mới đảo số đã ghi; tắt công tắc
 * hoặc dời ngày bật không đảo sổ cũ, và khi công tắc tắt thì không làm gì. Đảo trước, ghi sau;
 * cả hai xếp theo mã hàng để khóa số dư theo một thứ tự.
 */
export function planInvoiceStock(
  input: InvoiceStockPlanInput,
): InvoiceStockPlan {
  const eligible = isInvoiceStockEligible(input);
  if (!input.enabledFrom) return { eligible, steps: [] };
  const valid = isInvoiceStockValid(input);
  const reverse: Array<InvoiceStockStep & { itemCode: string }> = [];
  const post: Array<InvoiceStockStep & { itemCode: string }> = [];
  for (const link of input.links) {
    if (link.status === 'POSTED') {
      if (!valid)
        reverse.push({
          linkId: link.id,
          action: 'REVERSE',
          itemCode: link.itemCode ?? '',
        });
      continue;
    }
    const postable =
      (link.status === 'MATCHED' || link.status === 'SHORT') &&
      Boolean(link.itemCode) &&
      Number(link.qty) > 0;
    if (eligible && postable) {
      post.push({ linkId: link.id, action: 'POST', itemCode: link.itemCode! });
    }
  }
  return {
    eligible,
    steps: [...reverse.sort(byItemCode), ...post.sort(byItemCode)].map(
      ({ linkId, action }) => ({ linkId, action }),
    ),
  };
}
