import { Column, Entity, Index, Unique } from 'typeorm';

import { CoreAuditedEntity } from '@/v2/core/platform/base';

import type {
  CareAnchorSource,
  CareMessageCampaign,
  CareMessageStatus,
} from './customer-care.enums';

/**
 * Hàng đợi kiêm nhật ký tin ZBS (bảng `customer_care_messages_garage`, plan 6.2).
 * `dedupeKey` UNIQUE chặn gửi trùng; `trackingId` gửi kèm ZBS để ghép webhook. Không chứa token.
 */
@Entity('customer_care_messages_garage')
@Index('IDX_customer_care_messages_garage_status_scheduled', [
  'status',
  'scheduledAt',
])
@Unique('UQ_customer_care_messages_garage_dedupe_key', ['dedupeKey'])
@Unique('UQ_customer_care_messages_garage_tracking_id', ['trackingId'])
@Unique('UQ_customer_care_messages_garage_voucher_code', ['voucherCode'])
export class CustomerCareMessageGarage extends CoreAuditedEntity {
  @Column({ type: 'varchar', length: 50, name: 'campaign' })
  campaign: CareMessageCampaign;

  @Column({ type: 'uuid', name: 'case_id', nullable: true })
  caseId: string | null;

  /** Phiếu tiếp nhận của tin xác nhận nhận xe (`RECEPTION_RECEIVED`). */
  @Column({ type: 'uuid', name: 'reception_id', nullable: true })
  receptionId: string | null;

  @Column({ type: 'uuid', name: 'customer_id', nullable: true })
  customerId: string | null;

  /** SĐT dạng Zalo (`84` + 9 số). */
  @Column({ type: 'varchar', length: 15, name: 'phone', nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 120, name: 'dedupe_key' })
  dedupeKey: string;

  @Column({ type: 'timestamptz', name: 'anchor_at', nullable: true })
  anchorAt: Date | null;

  @Column({
    type: 'varchar',
    length: 30,
    name: 'anchor_source',
    nullable: true,
  })
  anchorSource: CareAnchorSource | null;

  @Column({ type: 'timestamptz', name: 'scheduled_at', default: () => 'now()' })
  scheduledAt: Date;

  @Column({ type: 'varchar', length: 30, name: 'status', default: 'PENDING' })
  status: CareMessageStatus;

  @Column({ type: 'text', name: 'skip_reason', nullable: true })
  skipReason: string | null;

  @Column({ type: 'uuid', name: 'dedupe_of_message_id', nullable: true })
  dedupeOfMessageId: string | null;

  @Column({ type: 'varchar', length: 50, name: 'template_id', nullable: true })
  templateId: string | null;

  @Column({ type: 'jsonb', name: 'template_data', default: () => "'{}'" })
  templateData: Record<string, string>;

  @Column({
    type: 'varchar',
    length: 64,
    name: 'tracking_id',
    default: () => "replace(gen_random_uuid()::text, '-', '')",
  })
  trackingId: string;

  @Column({ type: 'varchar', length: 64, name: 'zalo_msg_id', nullable: true })
  zaloMsgId: string | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'price_estimate',
    nullable: true,
  })
  priceEstimate: string | null;

  @Column({ type: 'integer', name: 'error_code', nullable: true })
  errorCode: number | null;

  @Column({ type: 'text', name: 'error_message', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'smallint', name: 'attempts', default: 0 })
  attempts: number;

  @Column({ type: 'timestamptz', name: 'sent_at', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'timestamptz', name: 'delivered_at', nullable: true })
  deliveredAt: Date | null;

  // GĐ2: voucher sinh nhật
  @Column({
    type: 'varchar',
    length: 20,
    name: 'voucher_code',
    nullable: true,
  })
  voucherCode: string | null;

  @Column({ type: 'timestamptz', name: 'voucher_expires_at', nullable: true })
  voucherExpiresAt: Date | null;

  @Column({ type: 'timestamptz', name: 'voucher_redeemed_at', nullable: true })
  voucherRedeemedAt: Date | null;

  @Column({ type: 'uuid', name: 'voucher_redeemed_case_id', nullable: true })
  voucherRedeemedCaseId: string | null;

  @Column({ type: 'uuid', name: 'voucher_redeemed_by', nullable: true })
  voucherRedeemedBy: string | null;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'voucher_discount_amount',
    nullable: true,
  })
  voucherDiscountAmount: string | null;
}
