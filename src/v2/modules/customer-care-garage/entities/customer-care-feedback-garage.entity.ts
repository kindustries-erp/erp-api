import { Column, Entity, Unique } from 'typeorm';

import { CoreAuditedEntity } from '@/v2/core/platform/base';

import type { CareFeedbackHandlingStatus } from './customer-care.enums';

/** Đánh giá của khách cho một tin (bảng `customer_care_feedbacks_garage`, plan 4.4, 6.3). */
@Entity('customer_care_feedbacks_garage')
@Unique('UQ_customer_care_feedbacks_garage_message_id', ['messageId'])
export class CustomerCareFeedbackGarage extends CoreAuditedEntity {
  @Column({ type: 'uuid', name: 'message_id' })
  messageId: string;

  @Column({ type: 'uuid', name: 'case_id', nullable: true })
  caseId: string | null;

  @Column({ type: 'uuid', name: 'customer_id', nullable: true })
  customerId: string | null;

  /** 1–5 sao. */
  @Column({ type: 'smallint', name: 'rating' })
  rating: number;

  @Column({ type: 'text', name: 'comment', nullable: true })
  comment: string | null;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'source',
    default: 'ZALO_RATING',
  })
  source: 'ZALO_RATING';

  @Column({ type: 'timestamptz', name: 'received_at', default: () => 'now()' })
  receivedAt: Date;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'handling_status',
    default: 'NEW',
  })
  handlingStatus: CareFeedbackHandlingStatus;

  @Column({ type: 'uuid', name: 'handled_by', nullable: true })
  handledBy: string | null;

  @Column({ type: 'timestamptz', name: 'handled_at', nullable: true })
  handledAt: Date | null;

  @Column({ type: 'text', name: 'handling_note', nullable: true })
  handlingNote: string | null;
}
