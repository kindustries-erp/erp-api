import { Entity } from 'typeorm';
import { BaseInvoiceEntity } from '@/v2/core/invoices-core';

/**
 * Entity FinanceInvoice trỏ bảng `finance_invoices`.
 * Kế thừa toàn bộ cấu trúc cột từ BaseInvoiceEntity.
 */
@Entity({ name: 'finance_invoices' })
export class FinanceInvoice extends BaseInvoiceEntity {}

export { FinanceInvoice as Invoice };
