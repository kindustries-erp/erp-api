import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import {
  isZaloWebhookConfigured,
  verifyZaloSignature,
  ZaloOaUserClient,
  ZaloTokenService,
} from '@/v2/modules/zalo-oa';
import {
  appendCareWebhookLog,
  careWebhookLogFile,
} from '../helpers/care-webhook-log';
import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import { CareAlertService } from './care-alert.service';
import {
  CareFeedbackService,
  type ZaloFeedbackEvent,
} from './care-feedback.service';
import { CareOptOutService } from './care-opt-out.service';

interface ZaloWebhookEvent extends ZaloFeedbackEvent {
  event_name?: string;
  app_id?: string;
  timestamp?: string | number;
  user_id?: string;
  message?: ZaloFeedbackEvent['message'] & { delivery_time?: string };
}

interface WebhookTrace {
  eventName: string | null;
  reason?: string;
  eventTimestamp?: string;
}

export type WebhookResult =
  | 'DELIVERED'
  | 'FEEDBACK'
  | 'WITHDRAW'
  | 'IGNORED'
  | 'NOT_MATCHED'
  | 'REJECTED';

/**
 * Webhook Zalo (plan 4.4, 4.5, 4.6): kiểm chữ ký trên body thô. Sai chữ ký vẫn trả 200 (Zalo chỉ lưu Webhook URL khi nhận 200,
 * request kiểm tra lúc lưu URL không có chữ ký hợp lệ) nhưng bỏ qua, không xử lý gì (`REJECTED`).
 * - `user_received_message`: tin `SENT`/`UNKNOWN` → `DELIVERED`.
 * - `user_feedback`: ghi đánh giá, báo quản lý.
 * - `user_withdraw`: bật cờ theo user_id; tra SĐT (chạy nền để trả 200 nhanh), có SĐT thì chặn theo SĐT,
 *   không có thì báo quản lý. Không lưu dữ liệu Zalo nào khác của user.
 * Mọi xử lý idempotent (Zalo có thể gửi lại sự kiện).
 */
@Injectable()
export class CareWebhookService {
  private readonly logger = new Logger(CareWebhookService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly tokens: ZaloTokenService,
    private readonly users: ZaloOaUserClient,
    private readonly feedbacks: CareFeedbackService,
    private readonly optOuts: CareOptOutService,
    private readonly alerts: CareAlertService,
  ) {}

  async handle(
    rawBody: string,
    signatureHeader: string | string[] | undefined,
  ): Promise<WebhookResult> {
    const trace: WebhookTrace = { eventName: null };
    const result = await this.process(rawBody, signatureHeader, trace);
    await this.log(result, trace);
    return result;
  }

  private async process(
    rawBody: string,
    signatureHeader: string | string[] | undefined,
    trace: WebhookTrace,
  ): Promise<WebhookResult> {
    const config = this.tokens.config;
    let event: ZaloWebhookEvent;
    try {
      event = JSON.parse(rawBody) as ZaloWebhookEvent;
    } catch {
      trace.reason = 'body không phải JSON';
      return 'REJECTED';
    }
    // Cắt ngắn: tên sự kiện do bên ngoài gửi, không để log phình to
    trace.eventName =
      typeof event.event_name === 'string'
        ? event.event_name.slice(0, 64)
        : null;
    if (event.timestamp !== undefined)
      trace.eventTimestamp = String(event.timestamp);
    const valid =
      isZaloWebhookConfigured(config) &&
      (!event.app_id || event.app_id === config.appId) &&
      verifyZaloSignature({
        appId: config.appId,
        oaSecretKey: config.oaSecretKey,
        rawBody,
        timestamp:
          event.timestamp === undefined ? undefined : String(event.timestamp),
        header: signatureHeader,
      });
    if (!valid) {
      trace.reason = isZaloWebhookConfigured(config)
        ? 'sai chữ ký hoặc app_id'
        : 'chưa cấu hình ZALO_APP_ID/ZALO_OA_SECRET_KEY';
      return 'REJECTED';
    }

    switch (event.event_name) {
      case 'user_received_message':
        return this.markDelivered(event);
      case 'user_feedback':
        return (await this.feedbacks.record(event))
          ? 'FEEDBACK'
          : 'NOT_MATCHED';
      case 'user_withdraw':
        await this.withdraw(event);
        return 'WITHDRAW';
      default:
        return 'IGNORED';
    }
  }

  /** Log mọi webhook (console và file JSON Lines nếu có `ZALO_WEBHOOK_LOG_FILE`), không ghi dữ liệu cá nhân. */
  private async log(result: WebhookResult, trace: WebhookTrace) {
    const text = `Webhook Zalo: event=${trace.eventName ?? '-'} result=${result}${trace.reason ? ` (${trace.reason})` : ''}`;
    if (result === 'REJECTED') this.logger.warn(text);
    else this.logger.log(text);
    const file = careWebhookLogFile();
    if (!file) return;
    await appendCareWebhookLog(file, {
      receivedAt: new Date().toISOString(),
      eventName: trace.eventName,
      result,
      ...(trace.reason ? { reason: trace.reason } : {}),
      ...(trace.eventTimestamp ? { eventTimestamp: trace.eventTimestamp } : {}),
    });
  }

  private async markDelivered(event: ZaloWebhookEvent): Promise<WebhookResult> {
    const trackingId = event.message?.tracking_id;
    const msgId = event.message?.msg_id;
    if (!trackingId && !msgId) return 'NOT_MATCHED';
    const deliveryMs = Number(event.message?.delivery_time);
    const deliveredAt = Number.isFinite(deliveryMs)
      ? new Date(deliveryMs)
      : new Date();
    const qb = this.dataSource
      .createQueryBuilder()
      .update(CustomerCareMessageGarage)
      .set({ status: 'DELIVERED', deliveredAt })
      .where('status IN (:...statuses)', {
        statuses: ['SENDING', 'SENT', 'UNKNOWN'],
      });
    if (trackingId) qb.andWhere('tracking_id = :trackingId', { trackingId });
    else qb.andWhere('zalo_msg_id = :msgId', { msgId });
    const result = await qb.execute();
    return result.affected ? 'DELIVERED' : 'NOT_MATCHED';
  }

  private async withdraw(event: ZaloWebhookEvent) {
    const zaloUserId = event.user_id?.trim();
    if (!zaloUserId) return;
    await this.dataSource.transaction((m) =>
      this.optOuts.flagZaloUser(m, zaloUserId),
    );
    void this.resolveWithdrawPhone(zaloUserId).catch((err: unknown) =>
      this.logger.error(
        `Xử lý user_withdraw lỗi: ${err instanceof Error ? err.message : String(err)}`,
      ),
    );
  }

  /** Tra SĐT khách đã chia sẻ cho OA; có thì chặn theo SĐT, không thì báo quản lý bật cờ tay. */
  async resolveWithdrawPhone(zaloUserId: string): Promise<string | null> {
    const phone = await this.users.findSharedPhone(zaloUserId);
    if (phone) {
      await this.dataSource.transaction((m) =>
        this.optOuts.flagPhone(m, {
          phone,
          source: 'ZALO_WITHDRAW',
          zaloUserId,
          reason: 'Khách rút đồng ý trên Zalo',
        }),
      );
      return phone;
    }
    const setting = await this.dataSource
      .getRepository(CustomerCareSettingGarage)
      .findOne({ where: { key: 'THANKS_AFTER_SERVICE' } });
    await this.alerts.alert('WITHDRAW_NO_PHONE', {
      detail: `Zalo user_id ${zaloUserId}`,
      extraUserIds: setting?.lowRatingNotifyUserIds ?? [],
      dedupeKey: `WITHDRAW_NO_PHONE:${zaloUserId}`,
    });
    return null;
  }
}
