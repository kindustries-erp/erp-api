import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  type Relation,
} from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import type { CaseGarage } from './case-garage.entity';

/** Người mua trên hóa đơn nháp: khách hàng hoặc công ty bảo hiểm. */
export enum EinvoiceBuyerRole {
  CUSTOMER = 'CUSTOMER',
  INSURER = 'INSURER',
}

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

/**
 * Hóa đơn nháp Viettel SInvoice tạo từ phiếu dịch vụ garage, mỗi người mua tối đa một nháp còn hiệu lực
 * (unique một phần theo `case_id, buyer_role` khi chưa xóa và chưa `FAILED`). `transaction_uuid` là mã
 * kiểm trùng gửi Viettel, không dùng lại được nên lần thử sau tăng `attempt`.
 */
@Entity('case_einvoice_drafts_garage')
export class CaseEinvoiceDraftGarage extends CoreAuditedEntity {
  @Index()
  @Column({ type: 'uuid', name: 'case_id' })
  caseId: string;

  @ManyToOne('CaseGarage', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'case_id' })
  case?: Relation<CaseGarage>;

  @Column({ type: 'varchar', length: 20, name: 'buyer_role' })
  buyerRole: EinvoiceBuyerRole;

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
