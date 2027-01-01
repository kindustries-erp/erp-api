import type { BranchSummaryRow } from '@/v2/core/platform/branches';

import { InvoiceLineListItemDto } from '../dto/invoice-line-list.dto';
import type { InvoiceLineRow } from './invoice-line-source.sql';

const optionalNumber = (value: string | null): number | undefined =>
  value == null ? undefined : Number(value);

/** Số lấy nguyên từ SQL, không tính lại, để ô hiển thị luôn khớp bộ lọc và dòng tổng. */
export function toInvoiceLineListItem(
  row: InvoiceLineRow,
  branches: ReadonlyMap<string, BranchSummaryRow> = new Map(),
): InvoiceLineListItemDto {
  const branchIds = row.branch_ids ?? [];
  return {
    id: row.id,
    extraData: {},
    invoiceId: row.invoice_id,
    invoiceNo: row.invoice_no ?? undefined,
    serialNo: row.serial_no ?? undefined,
    invoiceDate: row.invoice_date_text ?? undefined,
    direction: row.direction,
    partner: row.partner ?? undefined,
    taxCode: row.partner_tax_code ?? undefined,
    branchIds,
    branches: branchIds.flatMap((id) => {
      const branch = branches.get(id);
      return branch ? [branch] : [];
    }),
    taxInvoiceStatus: row.tax_invoice_status ?? undefined,
    isCounted: row.is_counted,
    lineNo: row.line_no ?? undefined,
    invoiceSubcategory: row.invoice_subcategory,
    itemCode: row.item_code ?? undefined,
    description: row.description ?? undefined,
    unit: row.unit ?? undefined,
    quantity: optionalNumber(row.quantity),
    unitPrice: optionalNumber(row.unit_price),
    discountAmount: Number(row.discount_amount),
    preVatAmount: Number(row.pre_vat_amount),
    vatRate: optionalNumber(row.vat_rate),
    vatAmount: Number(row.vat_amount),
    totalAmount: Number(row.total_amount),
    computedFields: [
      row.unit_price_computed && 'unitPrice',
      row.vat_amount_computed && 'vatAmount',
      row.total_amount_computed && 'totalAmount',
    ].filter((field): field is string => !!field),
    lineKind: row.line_kind ?? undefined,
    vatRateLabel: row.vat_rate_label ?? undefined,
  };
}
