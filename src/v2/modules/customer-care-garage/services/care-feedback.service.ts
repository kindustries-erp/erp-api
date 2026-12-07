import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import type { UpdateFeedbackHandlingDto } from '../dto/customer-care-query.dto';
import { CustomerCareFeedbackGarage } from '../entities/customer-care-feedback-garage.entity';
import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import { CareAlertService } from './care-alert.service';

export const CUSTOMER_CARE_FEEDBACK_TARGET = 'CUSTOMER_CARE_FEEDBACK_GARAGE';

/** Payload `user_feedback` (template đánh giá dịch vụ). */
export interface ZaloFeedbackEvent {
  message?: {
    note?: string;
    rate?: number | string;
    submit_time?: string;
    msg_id?: string;
    feedbacks?: string[];
    tracking_id?: string;
    trackingId?: string;
  };
}

/**
 * Đánh giá của khách (plan 4.4, D4). Mỗi tin 1 đánh giá (ghi idempotent).
 * Đánh giá ≤ ngưỡng hoặc có lời bình: báo người nhận trong cài đặt (không có thì báo admin).
 * Đánh giá thấp ở trạng thái `NEW` (hạn xử lý 24h); đánh giá tốt mặc định `RESOLVED`.
 */
@Injectable()
export class CareFeedbackService {
  private readonly logger = new Logger(CareFeedbackService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly alerts: CareAlertService,
  ) {}

  /** Trả `null` khi không ghép được tin hoặc đánh giá đã ghi trước đó. */
  async record(
    event: ZaloFeedbackEvent,
  ): Promise<CustomerCareFeedbackGarage | null> {
    const msgInfo = event.message ?? {};
    const trackingId = msgInfo.tracking_id ?? msgInfo.trackingId;
    const rating = Number(msgInfo.rate);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      this.logger.warn('Đánh giá Zalo không có số sao hợp lệ, bỏ qua.');
      return null;
    }
    const messages = this.dataSource.getRepository(CustomerCareMessageGarage);
    const message =
      (trackingId ? await messages.findOne({ where: { trackingId } }) : null) ??
      (msgInfo.msg_id
        ? await messages.findOne({ where: { zaloMsgId: msgInfo.msg_id } })
        : null);
    if (!message) {
      this.logger.warn('Không ghép được đánh giá Zalo với tin nào, bỏ qua.');
      return null;
    }
    const setting = await this.dataSource
      .getRepository(CustomerCareSettingGarage)
      .findOne({ where: { key: 'THANKS_AFTER_SERVICE' } });
    const threshold = setting?.lowRatingThreshold ?? 3;
    const comment =
      [msgInfo.note?.trim(), ...(msgInfo.feedbacks ?? []).map((f) => f.trim())]
        .filter(Boolean)
        .join('; ') || null;
    const submitMs = Number(msgInfo.submit_time);
    const isLow = rating <= threshold;

    const result = await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(CustomerCareFeedbackGarage)
      .values({
        messageId: message.id,
        caseId: message.caseId,
        customerId: message.customerId,
        rating,
        comment: comment?.slice(0, 4000) ?? null,
        receivedAt: Number.isFinite(submitMs) ? new Date(submitMs) : new Date(),
        handlingStatus: isLow ? 'NEW' : 'RESOLVED',
      })
      .orIgnore()
      .returning('*')
      .execute();
    const inserted = (result.raw as { id: string }[])[0];
    if (!inserted) return null;
    const feedback = await this.dataSource
      .getRepository(CustomerCareFeedbackGarage)
      .findOneOrFail({ where: { id: inserted.id } });
    if (isLow || comment) {
      await this.notify(
        feedback,
        message,
        setting?.lowRatingNotifyUserIds ?? [],
      );
    }
    return feedback;
  }

  async updateHandling(
    id: string,
    dto: UpdateFeedbackHandlingDto,
    actorId?: string,
  ): Promise<{
    before: CustomerCareFeedbackGarage;
    after: CustomerCareFeedbackGarage;
  }> {
    const repo = this.dataSource.getRepository(CustomerCareFeedbackGarage);
    const row = await repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy đánh giá.');
    const before = { ...row } as CustomerCareFeedbackGarage;
    row.handlingStatus = dto.handlingStatus;
    if (dto.handlingNote !== undefined) row.handlingNote = dto.handlingNote;
    row.handledBy = actorId ?? null;
    row.handledAt = new Date();
    return { before, after: await repo.save(row) };
  }

  private async notify(
    feedback: CustomerCareFeedbackGarage,
    message: CustomerCareMessageGarage,
    notifyUserIds: string[],
  ) {
    const rows: {
      customer_name: string | null;
      license_plate: string | null;
      case_code: string | null;
    }[] = await this.dataSource.query(
      `SELECT gc.name AS customer_name, c.license_plate, c.case_code
       FROM (SELECT $1::uuid AS case_id, $2::uuid AS customer_id) x
       LEFT JOIN cases_garage c ON c.id = x.case_id
       LEFT JOIN garage_customers gc ON gc.id = x.customer_id`,
      [message.caseId, message.customerId],
    );
    const info = rows[0];
    const parts = [
      info?.customer_name,
      message.phone,
      info?.license_plate,
      info?.case_code ? `RO ${info.case_code}` : null,
    ].filter(Boolean);
    const payload = {
      title: `Khách đánh giá ${feedback.rating} sao${feedback.handlingStatus === 'NEW' ? ' - cần xử lý trong 24h' : ''}`,
      message: `${parts.join(' · ')}${feedback.comment ? `. Lời bình: ${feedback.comment}` : ''}`,
      type:
        feedback.handlingStatus === 'NEW'
          ? ('WARNING' as const)
          : ('INFO' as const),
      extraData: {
        feedbackId: feedback.id,
        caseId: message.caseId,
        rating: feedback.rating,
      },
      target: { module: CUSTOMER_CARE_FEEDBACK_TARGET, id: feedback.id },
    };
    if (notifyUserIds.length > 0) {
      await this.alerts.notifyUsers(notifyUserIds, payload);
    } else {
      await this.alerts.notifyAdmins(payload);
    }
  }
}
