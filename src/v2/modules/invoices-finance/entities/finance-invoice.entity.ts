import { Column, Entity } from 'typeorm';
import type { PdfFailKind } from '@/v2/core/engines/einvoice-gdt/original-pdf/pdf-failure.helper';
import { BaseInvoiceEntity } from '@/v2/core/data/invoices';

/**
 * Entity FinanceInvoice trỏ bảng `finance_invoices`.
 * Kế thừa toàn bộ cấu trúc cột từ BaseInvoiceEntity, thêm cột chẩn đoán
 * tải PDF gốc (chỉ có ở V2, không mirror sang V1).
 */
@Entity({ name: 'finance_invoices' })
export class FinanceInvoice extends BaseInvoiceEntity {
  /** Loại lỗi lần tải PDF gốc gần nhất (null khi chưa lỗi hoặc đã tải được) */
  @Column({
    type: 'varchar',
    length: 16,
    name: 'pdf_fail_kind',
    nullable: true,
  })
  pdfFailKind: PdfFailKind | null;

  /** Số lần tải PDF gốc tự động đã thử */
  @Column({ type: 'int', name: 'pdf_attempts', default: 0 })
  pdfAttempts: number;

  /** Thời điểm thử tải PDF gốc gần nhất */
  @Column({ type: 'timestamptz', name: 'pdf_attempted_at', nullable: true })
  pdfAttemptedAt: Date | null;
}

export { FinanceInvoice as Invoice };
