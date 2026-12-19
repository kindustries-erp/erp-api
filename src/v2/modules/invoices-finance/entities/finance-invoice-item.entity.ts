import { Column, Entity } from 'typeorm';
import { BaseInvoiceItemEntity } from '@/v2/core/data/invoices';

/**
 * Entity FinanceInvoiceItem trỏ bảng `finance_invoice_items`.
 * Kế thừa cấu trúc cột từ BaseInvoiceItemEntity, thêm thứ tự dòng (bảng V1 không có cột này).
 */
@Entity({ name: 'finance_invoice_items' })
export class FinanceInvoiceItem extends BaseInvoiceItemEntity {
  /** Thứ tự dòng trên hóa đơn gốc, từ 1. */
  @Column({ type: 'int', name: 'line_no', nullable: true })
  lineNo: number | null;
}

export { FinanceInvoiceItem as InvoiceItem };
