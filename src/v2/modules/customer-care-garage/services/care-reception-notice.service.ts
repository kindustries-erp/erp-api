import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import {
  isVnMobile,
  normalizeVnPhone,
} from '@/v2/modules/garage-customers/helpers/garage-customer-phone';
import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import type { CareMessageStatus } from '../entities/customer-care.enums';
import type { CareRecheck } from '../helpers/care-recheck';
import {
  buildTemplateData,
  vehicleNameOf,
} from '../helpers/care-template-data';
import { DAY_MS, nextSendSlot } from '../helpers/care-time';
import { CareOptOutService } from './care-opt-out.service';
import {
  CareReceptionReaderService,
  type CareReceptionRow,
} from './care-reception-reader.service';

export const RECEPTION_NOTICE_CAMPAIGN = 'RECEPTION_RECEIVED' as const;
/** Phiếu còn hiệu lực để gửi tin xác nhận: đã nhận xe hoặc đã giao. */
const LIVE_STATUSES = ['RECEIVED', 'DELIVERED'];

type Plan = {
  status: CareMessageStatus;
  phone: string | null;
  reason: string | null;
};

/**
 * Tin Zalo xác nhận tiếp nhận xe (plan garage-reception-zalo-notice):
 * - Xếp 1 tin khi phiếu chuyển sang Đã nhận xe (`dedupe_key = RECEPTION:<id>`); ngoài khung giờ thì dời
 *   sang đầu khung giờ kế tiếp; quá 1 ngày chưa gửi thì bỏ (`SKIPPED_EXPIRED`).
 * - Tin giao dịch: không tính giới hạn 30 ngày, chỉ chặn trùng theo phiếu và cờ không nhận tin.
 */
@Injectable()
export class CareReceptionNoticeService {
  private readonly logger = new Logger(CareReceptionNoticeService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly reader: CareReceptionReaderService,
    private readonly optOuts: CareOptOutService,
  ) {}

  /**
   * Gọi sau khi giao dịch nhận xe đã commit; lỗi chỉ ghi log, không làm hỏng việc nhận xe.
   * Trả trạng thái tin đã xếp, `null` khi chiến dịch tắt hoặc tin đã có.
   */
  async enqueueOnReceive(
    receptionId: string,
    now = new Date(),
  ): Promise<CareMessageStatus | null> {
    try {
      return await this.dataSource.transaction((m) =>
        this.enqueue(m, receptionId, now),
      );
    } catch (error) {
      this.logger.error(
        `Không xếp được tin xác nhận nhận xe cho phiếu ${receptionId}: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private async enqueue(
    m: EntityManager,
    receptionId: string,
    now: Date,
  ): Promise<CareMessageStatus | null> {
    const setting = await m
      .getRepository(CustomerCareSettingGarage)
      .findOne({ where: { key: RECEPTION_NOTICE_CAMPAIGN } });
    if (!setting?.enabled) return null;
    const row = await this.reader.findReception(m, receptionId);
    if (!row) return null;
    const plan = await this.plan(m, row);
    const scheduledAt =
      plan.status === 'PENDING' ? nextSendSlot(now, setting) : now;
    const result = await m
      .getRepository(CustomerCareMessageGarage)
      .createQueryBuilder()
      .insert()
      .values({
        campaign: RECEPTION_NOTICE_CAMPAIGN,
        receptionId,
        customerId: row.customerId,
        phone: plan.phone,
        dedupeKey: `RECEPTION:${receptionId}`,
        anchorAt: row.receivedAt ?? now,
        anchorSource: RECEPTION_NOTICE_CAMPAIGN,
        scheduledAt,
        status: plan.status,
        skipReason: plan.reason,
        templateId: setting.templateId,
        extraData: {
          expiresAt: new Date(scheduledAt.getTime() + DAY_MS).toISOString(),
        },
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    return (result.raw as unknown[]).length ? plan.status : null;
  }

  private async plan(m: EntityManager, row: CareReceptionRow): Promise<Plan> {
    if (!row.customerId) {
      return {
        status: 'SKIPPED_NO_CUSTOMER',
        phone: null,
        reason: 'Phiếu chưa gắn khách garage',
      };
    }
    const phone = normalizeVnPhone(row.customerPhone);
    if (!phone || !isVnMobile(phone)) {
      return {
        status: 'SKIPPED_INVALID_PHONE',
        phone,
        reason: 'SĐT khách không phải số di động hợp lệ',
      };
    }
    if (await this.optOuts.isOptedOut(phone, m)) {
      return {
        status: 'SKIPPED_OPT_OUT',
        phone,
        reason: 'Khách có cờ không nhận tin',
      };
    }
    return { status: 'PENDING', phone, reason: null };
  }

  /** Kiểm lại lúc gửi: phiếu còn hiệu lực, còn khách, SĐT hợp lệ, không có cờ không nhận tin. */
  async recheck(
    msg: CustomerCareMessageGarage,
    setting: CustomerCareSettingGarage,
  ): Promise<CareRecheck> {
    const m = this.dataSource.manager;
    const row = msg.receptionId
      ? await this.reader.findReception(m, msg.receptionId)
      : null;
    if (!row || row.isDeleted || !LIVE_STATUSES.includes(row.status)) {
      return {
        ok: false,
        status: 'CANCELLED_STALE',
        reason: 'Phiếu tiếp nhận đã hủy, đã xóa hoặc chưa nhận xe',
      };
    }
    const plan = await this.plan(m, row);
    if (plan.status !== 'PENDING') {
      return {
        ok: false,
        status:
          plan.status === 'SKIPPED_NO_CUSTOMER'
            ? 'CANCELLED_STALE'
            : plan.status,
        reason: plan.reason ?? '',
      };
    }
    return {
      ok: true,
      phone: plan.phone as string,
      templateData: buildTemplateData(setting.templateParamMap ?? {}, {
        customerName: row.customerName,
        licensePlate: row.licensePlate,
        caseCode: null,
        deliveredAt: null,
        vehicleName: vehicleNameOf(row.vehicleBrandName, row.vehicleModelName),
        receptionNo: row.receptionNo,
        receivedAt: row.receivedAt,
        advisorName: row.advisorName,
        branchName: row.branchName,
      }),
    };
  }
}
