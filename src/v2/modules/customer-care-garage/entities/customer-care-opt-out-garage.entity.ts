import { Column, Entity } from 'typeorm';

import { CoreAuditedEntity } from '@/v2/core/platform/base';

import type { CareOptOutSource } from './customer-care.enums';

/**
 * Cờ không nhận tin (bảng `customer_care_opt_outs_garage`, plan 4.5, 6.4).
 * Chặn theo SĐT hoặc Zalo user_id; gỡ cờ bằng `revokedAt`, không xóa dòng.
 */
@Entity('customer_care_opt_outs_garage')
export class CustomerCareOptOutGarage extends CoreAuditedEntity {
  @Column({ type: 'varchar', length: 15, name: 'phone', nullable: true })
  phone: string | null;

  @Column({
    type: 'varchar',
    length: 64,
    name: 'zalo_user_id',
    nullable: true,
  })
  zaloUserId: string | null;

  @Column({ type: 'uuid', name: 'customer_id', nullable: true })
  customerId: string | null;

  @Column({ type: 'varchar', length: 20, name: 'source' })
  source: CareOptOutSource;

  @Column({ type: 'text', name: 'reason', nullable: true })
  reason: string | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'timestamptz', name: 'revoked_at', nullable: true })
  revokedAt: Date | null;

  @Column({ type: 'uuid', name: 'revoked_by', nullable: true })
  revokedBy: string | null;
}
