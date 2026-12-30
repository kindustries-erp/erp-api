import type { InvoiceLineItemDto } from '../dto/invoice-line-item.dto';
import type { InvoiceLineItemRow } from './invoice-line-items.sql';

export function toInvoiceLineItem(row: InvoiceLineItemRow): InvoiceLineItemDto {
  return {
    id: row.id,
    itemCode: row.item_code ?? undefined,
    description: row.description ?? undefined,
    unit: row.unit ?? undefined,
    quantity: Number(row.quantity ?? 0),
    averageUnitPrice:
      row.average_unit_price == null
        ? undefined
        : Number(row.average_unit_price),
    preVatAmount: Number(row.pre_vat_amount),
    vatAmount: Number(row.vat_amount),
    totalAmount: Number(row.total_amount),
    lineCount: Number(row.line_count),
    invoiceDate: row.last_invoice_date_text ?? undefined,
  };
}
