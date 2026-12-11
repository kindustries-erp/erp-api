import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';

import {
  isVnMobile,
  normalizeVnPhone,
} from '@/v2/modules/garage-customers/helpers/garage-customer-phone';
import { ZaloTokenService, ZaloZbsClient } from '@/v2/modules/zalo-oa';
import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import type {
  CareCampaign,
  CareMessageStatus,
} from '../entities/customer-care.enums';
import { isExcludedCase } from '../helpers/care-candidate.rules';
import { decideFrequency } from '../helpers/care-frequency.rules';
import {
  decideSendOutcome,
  type SendOutcome,
} from '../helpers/care-send.policy';
import type { CareRecheck } from '../helpers/care-recheck';
import {
  buildTemplateData,
  vehicleNameOf,
} from '../helpers/care-template-data';
import {
  isWithinSendWindow,
  nextDaySendSlot,
  type SendWindow,
} from '../helpers/care-time';
import { CareAlertService } from './care-alert.service';
import { CareCaseReaderService } from './care-case-reader.service';
import { CareOptOutService } from './care-opt-out.service';
import { CareReceptionNoticeService } from './care-reception-notice.service';

export const CARE_DISPATCH_BATCH_SIZE = 20;
/** Chiến dịch job gửi xử lý (sinh nhật GĐ2 chưa gửi). */
export const CARE_DISPATCH_CAMPAIGNS: readonly CareCampaign[] = [
  'THANKS_AFTER_SERVICE',
  'RECEPTION_RECEIVED',
];
/** Tin `UNKNOWN` quá 24 giờ chưa có webhook nhận tin thì báo admin. */
export const CARE_UNKNOWN_ALERT_MS = 24 * 60 * 60 * 1000;

export interface DispatchSummary {
  claimed: number;
  sent: number;
  expired: number;
  stopped: boolean;
  byStatus: Partial<Record<CareMessageStatus, number>>;
}

/** Kết quả gửi ngay một tin (sau khi lưu). */
export interface CareSendNowResult {
  id: string;
  status: CareMessageStatus;
  errorCode: number | null;
  errorMessage: string | null;
  skipReason: string | null;
}

type Recheck = CareRecheck;

/**
 * Gửi tin đến hạn (plan 4.2, 4.6, 4.8). Mỗi lần chạy:
 * 1. Tin `PENDING` quá hạn N + 2 → `SKIPPED_EXPIRED`.
 * 2. Nhận lô bằng `FOR UPDATE SKIP LOCKED`, đổi `SENDING` và commit trước khi gọi Zalo (hai luồng không gửi trùng).
 * 3. Từng tin: kiểm lại điều kiện; sai → `CANCELLED_STALE`/`SKIPPED_*`; đúng → gửi ZBS, ghi kết quả theo bảng mã lỗi.
 * Lỗi dừng lô (token, số dư, cấu hình) thì trả các tin còn lại về `PENDING` và báo admin.
 */
@Injectable()
export class CareDispatchService {
  private readonly logger = new Logger(CareDispatchService.name);
  private running = false;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly zbs: ZaloZbsClient,
    private readonly tokens: ZaloTokenService,
    private readonly reader: CareCaseReaderService,
    private readonly optOuts: CareOptOutService,
    private readonly alerts: CareAlertService,
    private readonly receptionNotice: CareReceptionNoticeService,
  ) {}

  async dispatchDue(now = new Date()): Promise<DispatchSummary> {
    const summary: DispatchSummary = {
      claimed: 0,
      sent: 0,
      expired: 0,
      stopped: false,
      byStatus: {},
    };
    if (this.running) return summary;
    this.running = true;
    try {
      summary.expired = await this.expireOverdue(now);
      await this.alertStaleUnknown(now);
      const settings = (
        await this.dataSource.getRepository(CustomerCareSettingGarage).find({
          where: { key: In([...CARE_DISPATCH_CAMPAIGNS]), enabled: true },
          order: { key: 'ASC' },
        })
      ).filter((setting) => isWithinSendWindow(now, setting));
      if (settings.length === 0) return summary;
      if (this.tokens.status !== 'OK') {
        summary.stopped = true;
        if (this.tokens.status === 'TOKEN_INVALID') {
          await this.alerts.alert('TOKEN', {
            detail: this.tokens.getConnectionInfo().lastError ?? undefined,
          });
        }
        return summary;
      }
      for (const setting of settings) {
        await this.dispatchCampaign(setting, now, summary);
        if (summary.stopped) break;
      }
      if (summary.sent > 0) this.alerts.reset('TOKEN');
      return summary;
    } finally {
      this.running = false;
    }
  }

  /**
   * Gửi ngay một tin `PENDING` (thao tác tay trong Nhật ký tin): bỏ qua `scheduledAt` nhưng vẫn chặn
   * chiến dịch tắt, ngoài khung giờ, token lỗi, và kiểm lại điều kiện như job (`processOne`).
   * Khóa đúng tin đó (`SKIP LOCKED`) nên không gửi trùng với job.
   */
  async sendNow(id: string, now = new Date()): Promise<CareSendNowResult> {
    const repo = this.dataSource.getRepository(CustomerCareMessageGarage);
    const msg = await repo.findOne({ where: { id } });
    if (!msg) throw new NotFoundException('Không tìm thấy tin');
    if (msg.status !== 'PENDING') {
      throw new ConflictException(
        `Chỉ gửi ngay được tin đang chờ gửi (hiện tại: ${msg.status})`,
      );
    }
    if (!CARE_DISPATCH_CAMPAIGNS.includes(msg.campaign as CareCampaign)) {
      throw new ConflictException('Chiến dịch này chưa hỗ trợ gửi');
    }
    const setting = await this.dataSource
      .getRepository(CustomerCareSettingGarage)
      .findOne({ where: { key: msg.campaign as CareCampaign } });
    if (!setting?.enabled) throw new ConflictException('Chiến dịch đang tắt');
    if (!isWithinSendWindow(now, setting)) {
      throw new ConflictException(
        `Ngoài khung giờ gửi (${setting.sendHourFrom}h–${setting.sendHourTo}h${setting.skipSunday ? ', không gửi Chủ nhật' : ''})`,
      );
    }
    if (this.tokens.status !== 'OK') {
      throw new ConflictException('Kết nối Zalo OA chưa sẵn sàng');
    }
    const [claimed] = await this.claim(msg.campaign, now, id);
    if (!claimed) {
      throw new ConflictException('Tin đang được gửi hoặc đã đổi trạng thái');
    }
    const outcome = await this.processOne(claimed, setting, now);
    if (outcome.stopBatch) await this.handleStop(outcome);
    if (outcome.status === 'SENT') this.alerts.reset('TOKEN');
    const saved = await repo.findOne({ where: { id } });
    return {
      id,
      status: saved?.status ?? outcome.status,
      errorCode: saved?.errorCode ?? outcome.errorCode ?? null,
      errorMessage: saved?.errorMessage ?? outcome.errorMessage ?? null,
      skipReason: saved?.skipReason ?? null,
    };
  }

  /** Gửi lô tin đến hạn của một chiến dịch; lỗi dừng lô thì đặt `summary.stopped`. */
  private async dispatchCampaign(
    setting: CustomerCareSettingGarage,
    now: Date,
    summary: DispatchSummary,
  ) {
    const claimed = await this.claim(setting.key, now);
    summary.claimed += claimed.length;
    for (let i = 0; i < claimed.length; i += 1) {
      const outcome = await this.processOne(claimed[i], setting, now);
      summary.byStatus[outcome.status] =
        (summary.byStatus[outcome.status] ?? 0) + 1;
      if (outcome.status === 'SENT') summary.sent += 1;
      if (outcome.stopBatch) {
        summary.stopped = true;
        await this.release(claimed.slice(i + 1));
        await this.handleStop(outcome);
        return;
      }
    }
  }

  /** Tin chờ gửi đã quá hạn N + 2 ngày (lưu ở `extra_data.expiresAt` khi xếp tin). */
  private async expireOverdue(now: Date): Promise<number> {
    const result: [unknown, number] = await this.dataSource.query(
      `UPDATE customer_care_messages_garage
       SET status = 'SKIPPED_EXPIRED', skip_reason = 'Quá hạn gửi', updated_at = now()
       WHERE status = 'PENDING' AND extra_data ? 'expiresAt'
         AND (extra_data->>'expiresAt')::timestamptz <= $1`,
      [now],
    );
    return Number(result?.[1] ?? 0);
  }

  private async alertStaleUnknown(now: Date) {
    const [{ count }]: { count: string }[] = await this.dataSource.query(
      `SELECT COUNT(*) AS count FROM customer_care_messages_garage
       WHERE status = 'UNKNOWN' AND updated_at <= $1`,
      [new Date(now.getTime() - CARE_UNKNOWN_ALERT_MS)],
    );
    if (Number(count) > 0) {
      await this.alerts.alert('UNCERTAIN', { detail: `${count} tin` });
    }
  }

  /**
   * Nhận lô và đổi `SENDING` trong transaction riêng (commit trước khi gọi Zalo).
   * Có `onlyId` thì chỉ nhận đúng tin đó và bỏ qua `scheduledAt` (gửi ngay).
   */
  private claim(
    campaign: string,
    now: Date,
    onlyId?: string,
  ): Promise<CustomerCareMessageGarage[]> {
    return this.dataSource.transaction(async (m) => {
      const qb = m
        .getRepository(CustomerCareMessageGarage)
        .createQueryBuilder('msg')
        .where('msg.status = :status', { status: 'PENDING' })
        .andWhere('msg.campaign = :campaign', { campaign });
      if (onlyId) qb.andWhere('msg.id = :onlyId', { onlyId });
      else qb.andWhere('msg.scheduledAt <= :now', { now });
      const rows = await qb
        .orderBy('msg.scheduledAt', 'ASC')
        .limit(CARE_DISPATCH_BATCH_SIZE)
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getMany();
      if (rows.length === 0) return [];
      await m
        .createQueryBuilder()
        .update(CustomerCareMessageGarage)
        .set({ status: 'SENDING', attempts: () => 'attempts + 1' })
        .whereInIds(rows.map((r) => r.id))
        .execute();
      return rows.map((r) => ({
        ...r,
        status: 'SENDING' as const,
        attempts: r.attempts + 1,
      }));
    });
  }

  /** Trả các tin đã nhận nhưng chưa xử lý về `PENDING` (không tính lần thử). */
  private async release(rows: CustomerCareMessageGarage[]) {
    if (rows.length === 0) return;
    await this.dataSource
      .createQueryBuilder()
      .update(CustomerCareMessageGarage)
      .set({ status: 'PENDING', attempts: () => 'GREATEST(attempts - 1, 0)' })
      .whereInIds(rows.map((r) => r.id))
      .andWhere('status = :status', { status: 'SENDING' })
      .execute();
  }

  private async processOne(
    msg: CustomerCareMessageGarage,
    setting: CustomerCareSettingGarage,
    now: Date,
  ): Promise<SendOutcome> {
    const check =
      msg.campaign === 'RECEPTION_RECEIVED'
        ? await this.receptionNotice.recheck(msg, setting)
        : await this.recheck(msg, setting, now);
    if (!check.ok) {
      const outcome: SendOutcome = {
        status: check.status,
        scheduledAt: check.scheduledAt,
      };
      await this.save(msg.id, outcome, {
        skipReason: check.reason,
        attemptsDelta: check.status === 'PENDING' ? -1 : 0,
      });
      return outcome;
    }
    const templateId = msg.templateId ?? setting.templateId;
    if (!templateId) {
      const outcome: SendOutcome = {
        status: 'PENDING',
        stopBatch: true,
        alert: 'TEMPLATE',
      };
      await this.save(msg.id, outcome, { attemptsDelta: -1 });
      return outcome;
    }
    const result = await this.zbs.sendTemplate({
      phone: check.phone,
      templateId,
      templateData: check.templateData,
      trackingId: msg.trackingId,
    });
    const outcome = decideSendOutcome(result, {
      attempts: msg.attempts,
      now,
      window: setting,
    });
    await this.save(msg.id, outcome, {
      phone: check.phone,
      templateId,
      templateData: check.templateData,
      zaloMsgId: result.outcome === 'SENT' ? result.msgId : undefined,
      sentAt: result.outcome === 'SENT' ? result.sentAt : undefined,
      // Chỉ lần thử do lỗi kết nối mới tính vào giới hạn 3 lần; hoãn vì quota/dừng lô thì không.
      attemptsDelta: outcome.status === 'PENDING' && !outcome.retry ? -1 : 0,
    });
    if (outcome.optOut) {
      await this.dataSource.transaction((m) =>
        this.optOuts.flagPhone(m, {
          phone: check.phone,
          source: 'ZALO_BLOCK',
          customerId: msg.customerId,
          reason: `Zalo trả lỗi ${outcome.errorCode}: khách từ chối nhận tin`,
        }),
      );
    }
    return outcome;
  }

  /** Kiểm lại điều kiện lúc gửi (D2, Q4, D14). */
  private async recheck(
    msg: CustomerCareMessageGarage,
    setting: CustomerCareSettingGarage,
    now: Date,
  ): Promise<Recheck> {
    const m: EntityManager = this.dataSource.manager;
    const row = msg.caseId ? await this.reader.findCase(m, msg.caseId) : null;
    if (
      !row ||
      row.status !== 'COMPLETED' ||
      row.isDeleted ||
      row.externalDeletedAt ||
      isExcludedCase(row)
    ) {
      return {
        ok: false,
        status: 'CANCELLED_STALE',
        reason: 'Phiếu không còn hoàn thành, đã xóa hoặc thuộc nhóm loại trừ',
      };
    }
    if (!row.customerId) {
      return {
        ok: false,
        status: 'CANCELLED_STALE',
        reason: 'Phiếu không còn gắn khách garage',
      };
    }
    const phone = normalizeVnPhone(row.customerPhone);
    if (!phone || !isVnMobile(phone)) {
      return {
        ok: false,
        status: 'SKIPPED_INVALID_PHONE',
        reason: 'SĐT khách không còn hợp lệ',
      };
    }
    if (await this.optOuts.isOptedOut(phone)) {
      return {
        ok: false,
        status: 'SKIPPED_OPT_OUT',
        reason: 'Khách có cờ không nhận tin',
      };
    }
    if (row.hasOpenCase) {
      return {
        ok: false,
        status: 'PENDING',
        reason: 'Khách còn phiếu đang mở, hoãn gửi',
        scheduledAt: nextDaySendSlot(now, setting as SendWindow),
      };
    }
    const counts = await this.reader.countForFrequency(m, {
      phone,
      campaign: msg.campaign,
      dedupeDays: setting.dedupeDays,
      now,
      excludeId: msg.id,
    });
    const decision = decideFrequency({
      sentLast30d: counts.sentLast30d,
      maxPer30d: setting.maxPerPhone30d,
      // Lúc gửi chỉ chặn trùng với tin đã gửi, không chặn với tin khác đang chờ.
      sameCampaignWithinDedupe: 0,
    });
    if (decision !== 'OK') {
      return {
        ok: false,
        status: decision,
        reason: `Đủ ${setting.maxPerPhone30d} tin/30 ngày cho SĐT`,
      };
    }
    return {
      ok: true,
      phone,
      templateData: buildTemplateData(setting.templateParamMap ?? {}, {
        customerName: row.customerName,
        licensePlate: row.licensePlate,
        caseCode: row.caseCode,
        deliveredAt: msg.anchorAt,
        vehicleName: vehicleNameOf(row.vehicleBrandName, row.vehicleModelName),
      }),
    };
  }

  private async save(
    id: string,
    outcome: SendOutcome,
    extra: {
      skipReason?: string;
      phone?: string;
      templateId?: string;
      templateData?: Record<string, string>;
      zaloMsgId?: string;
      sentAt?: Date;
      attemptsDelta?: number;
    },
  ) {
    const set: Record<string, unknown> = { status: outcome.status };
    if (outcome.scheduledAt) set.scheduledAt = outcome.scheduledAt;
    if (outcome.errorCode !== undefined) set.errorCode = outcome.errorCode;
    if (outcome.errorMessage !== undefined) {
      set.errorMessage = outcome.errorMessage;
    }
    if (extra.skipReason !== undefined) set.skipReason = extra.skipReason;
    if (extra.phone) set.phone = extra.phone;
    if (extra.templateId) set.templateId = extra.templateId;
    if (extra.templateData) set.templateData = extra.templateData;
    if (extra.zaloMsgId) set.zaloMsgId = extra.zaloMsgId;
    if (extra.sentAt) set.sentAt = extra.sentAt;
    if (extra.attemptsDelta) {
      set.attempts = () => `GREATEST(attempts + (${extra.attemptsDelta}), 0)`;
    }
    await this.dataSource
      .createQueryBuilder()
      .update(CustomerCareMessageGarage)
      .set(set)
      .where('id = :id', { id })
      .execute();
  }

  private async handleStop(outcome: SendOutcome) {
    if (outcome.stopAll) {
      await this.dataSource
        .createQueryBuilder()
        .update(CustomerCareSettingGarage)
        .set({ enabled: false })
        .where('enabled = true')
        .execute();
      this.logger.error('OA bị chặn gửi tin qua SĐT: đã tắt mọi chiến dịch.');
    }
    if (outcome.alert) {
      await this.alerts.alert(outcome.alert, {
        detail: outcome.errorCode ? `mã ${outcome.errorCode}` : undefined,
      });
    }
  }
}
