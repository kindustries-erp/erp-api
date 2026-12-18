import { Entity } from 'typeorm';
import { BaseInvoiceItemEntity } from '@/v2/core/data/invoices';

/**
 * Entity FinanceInvoiceItem trỏ bảng `finance_invoice_items`.
 * Kế thừa toàn bộ cấu trúc cột từ BaseInvoiceItemEntity.
 */
@Entity({ name: 'finance_invoice_items' })
export class FinanceInvoiceItem extends BaseInvoiceItemEntity {}

export { FinanceInvoiceItem as InvoiceItem };
