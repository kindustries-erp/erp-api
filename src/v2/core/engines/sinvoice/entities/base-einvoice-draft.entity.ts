import { Column, Index } from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base';

/**
 * - `PENDING`: đã ghi, đang gọi Viettel.
 * - `SENT`: Viettel đã nhận nháp.
 * - `ISSUED`: đã phát hành trên web SInvoice (có số hóa đơn).
 * - `FAILED`: gọi lỗi hoặc nháp bị xóa; được tạo lại với mã giao dịch mới.
 */
export enum EinvoiceDraftStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  ISSUED = 'ISSUED',
  FAILED = 'FAILED',
}

/** "Đã xuất hóa đơn" gồm cả nháp Viettel đã nhận và hóa đơn đã phát hành. */
export const EINVOICE_EXPORTED_STATUSES = [
  EinvoiceDraftStatus.SENT,
  EinvoiceDraftStatus.ISSUED,
] as const;

/**
 * Khung một lần gửi hóa đơn nháp Viettel SInvoice, không gắn với loại chứng từ nào. Bảng cụ thể phải có
 * unique một phần `(document_type, document_id, buyer_role)` khi chưa xóa và chưa `FAILED`.
 * `transaction_uuid` là mã kiểm trùng gửi Viettel, không dùng lại được nên lần thử sau tăng `attempt`.
 */
export abstract class BaseEinvoiceDraftEntity extends CoreAuditedEntity {
  /** Loại chứng từ nguồn, theo `EinvoiceDraftSource.documentType`. */
  @Column({ type: 'varchar', length: 40, name: 'document_type' })
  documentType: string;

  @Index()
  @Column({ type: 'uuid', name: 'document_id' })
  documentId: string;

  /** Mã chứng từ lúc tạo nháp, để hiện trong danh sách chung. */
  @Column({
    type: 'varchar',
    length: 100,
    name: 'document_code',
    nullable: true,
  })
  documentCode: string | null;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  /** Bên mua trong một chứng từ (ví dụ khách và bảo hiểm); mỗi bên một nháp còn hiệu lực. */
  @Column({ type: 'varchar', length: 20, name: 'buyer_role' })
  buyerRole: string;

  @Column({ type: 'varchar', length: 400, name: 'buyer_name', nullable: true })
  buyerName: string | null;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'buyer_tax_code',
    nullable: true,
  })
  buyerTaxCode: string | null;

  @Column({ type: 'int', default: 1 })
  attempt: number;

  @Column({
    type: 'varchar',
    length: 36,
    name: 'transaction_uuid',
    unique: true,
  })
  transactionUuid: string;

  @Column({ type: 'varchar', length: 20, default: EinvoiceDraftStatus.PENDING })
  status: EinvoiceDraftStatus;

  @Column({ type: 'varchar', length: 32, name: 'supplier_tax_code' })
  supplierTaxCode: string;

  @Column({ type: 'varchar', length: 20, name: 'template_code' })
  templateCode: string;

  @Column({ type: 'varchar', length: 25, name: 'invoice_series' })
  invoiceSeries: string;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'total_amount_with_tax',
    default: 0,
  })
  totalAmountWithTax: string;

  @Column({ type: 'jsonb', name: 'request_payload', nullable: true })
  requestPayload: Record<string, unknown> | null;

  @Column({ type: 'jsonb', name: 'response_payload', nullable: true })
  responsePayload: Record<string, unknown> | null;

  @Column({ type: 'text', name: 'error_message', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'varchar', length: 35, name: 'invoice_no', nullable: true })
  invoiceNo: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'reservation_code',
    nullable: true,
  })
  reservationCode: string | null;

  @Column({ type: 'timestamptz', name: 'issued_at', nullable: true })
  issuedAt: Date | null;

  @Column({ type: 'boolean', name: 'is_deleted', default: false })
  isDeleted: boolean;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;
}
