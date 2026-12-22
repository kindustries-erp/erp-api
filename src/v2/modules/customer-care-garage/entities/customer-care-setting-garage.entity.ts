import { Column, Entity, Unique } from 'typeorm';

import { CoreAuditedEntity } from '@/v2/core/platform/base';

import type { CareCampaign } from './customer-care.enums';

/** Cấu hình voucher của chiến dịch sinh nhật (GĐ2). */
export interface CareVoucherConfig {
  amount?: number;
  validDays?: number;
  codePrefix?: string;
}

/**
 * Cấu hình một chiến dịch chăm sóc khách garage (bảng `customer_care_settings_garage`, plan 4.0, 6.1).
 * Không có token: token Zalo chỉ nằm trong env (D10).
 */
@Entity('customer_care_settings_garage')
@Unique('UQ_customer_care_settings_garage_key', ['key'])
export class CustomerCareSettingGarage extends CoreAuditedEntity {
  @Column({ type: 'varchar', length: 50, name: 'key' })
  key: CareCampaign;

  @Column({ type: 'boolean', name: 'enabled', default: false })
  enabled: boolean;

  /** Tin cảm ơn: gửi sau N ngày kể từ ngày giao xe (1–30). */
  @Column({ type: 'smallint', name: 'delay_days', nullable: true })
  delayDays: number | null;

  /** Sinh nhật: gửi trước N ngày (0–7). */
  @Column({ type: 'smallint', name: 'days_before', nullable: true })
  daysBefore: number | null;

  @Column({ type: 'smallint', name: 'send_hour_from', default: 8 })
  sendHourFrom: number;

  @Column({ type: 'smallint', name: 'send_hour_to', default: 21 })
  sendHourTo: number;

  @Column({ type: 'boolean', name: 'skip_sunday', default: true })
  skipSunday: boolean;

  @Column({ type: 'varchar', length: 50, name: 'template_id', nullable: true })
  templateId: string | null;

  /** Tham số template ZBS → nguồn dữ liệu ERP (vd `{ "customer_name": "customerName" }`). */
  @Column({
    type: 'jsonb',
    name: 'template_param_map',
    default: () => "'{}'",
  })
  templateParamMap: Record<string, string>;

  /** Chỉ xét phiếu / sinh nhật từ mốc này (đặt bằng thời điểm bật). */
  @Column({ type: 'timestamptz', name: 'active_from', nullable: true })
  activeFrom: Date | null;

  @Column({ type: 'smallint', name: 'dedupe_days', default: 7 })
  dedupeDays: number;

  @Column({ type: 'smallint', name: 'max_per_phone_30d', default: 2 })
  maxPerPhone30d: number;

  @Column({ type: 'smallint', name: 'low_rating_threshold', default: 3 })
  lowRatingThreshold: number;

  @Column({
    type: 'uuid',
    array: true,
    name: 'low_rating_notify_user_ids',
    default: () => "'{}'",
  })
  lowRatingNotifyUserIds: string[];

  @Column({ type: 'jsonb', name: 'voucher_config', nullable: true })
  voucherConfig: CareVoucherConfig | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;
}
