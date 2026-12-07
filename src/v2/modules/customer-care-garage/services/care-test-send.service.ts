import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';

import { normalizeVnPhone } from '@/v2/modules/garage-customers/helpers/garage-customer-phone';
import { ZaloZbsClient } from '@/v2/modules/zalo-oa';
import type { TestSendCareDto } from '../dto/customer-care-settings.dto';
import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { decideSendOutcome } from '../helpers/care-send.policy';
import {
  buildTemplateData,
  sampleTemplateContext,
} from '../helpers/care-template-data';
import { CareSettingsService } from './care-settings.service';

/** Tối đa 5 lần gửi thử mỗi giờ cho mỗi người (plan 4.8 C). */
export const CARE_TEST_SEND_LIMIT = 5;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Gửi thử template của chiến dịch. Chỉ tới SĐT trong `ZALO_DEV_ALLOWED_PHONES` (kể cả khi chạy production),
 * ghi tin `campaign = TEST`, không tính vào giới hạn tần suất.
 */
@Injectable()
export class CareTestSendService {
  private readonly history = new Map<string, number[]>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly settings: CareSettingsService,
    private readonly zbs: ZaloZbsClient,
  ) {}

  async testSend(
    key: string,
    dto: TestSendCareDto,
    actorId: string | undefined,
    now = new Date(),
  ) {
    const setting = await this.settings.get(key);
    const phone = normalizeVnPhone(dto.phone);
    if (!phone || !this.zbs.isPhoneAllowedInDev(phone)) {
      throw new BadRequestException(
        'Chỉ gửi thử tới SĐT có trong ZALO_DEV_ALLOWED_PHONES.',
      );
    }
    if (!setting.templateId) {
      throw new BadRequestException('Chiến dịch chưa có template ZBS.');
    }
    this.consumeQuota(actorId ?? 'anonymous', now);

    const templateData =
      dto.templateData ??
      buildTemplateData(
        setting.templateParamMap ?? {},
        sampleTemplateContext(now),
      );
    const repo = this.dataSource.getRepository(CustomerCareMessageGarage);
    const message = await repo.save(
      repo.create({
        campaign: 'TEST',
        phone,
        dedupeKey: `TEST:${randomUUID()}`,
        trackingId: randomUUID().replace(/-/g, ''),
        scheduledAt: now,
        status: 'SENDING',
        templateId: setting.templateId,
        templateData,
        attempts: 1,
        extraData: { testedBy: actorId ?? null, settingKey: setting.key },
      }),
    );
    const result = await this.zbs.sendTemplate({
      phone,
      templateId: setting.templateId,
      templateData,
      trackingId: message.trackingId,
    });
    const outcome = decideSendOutcome(result, {
      attempts: CARE_TEST_SEND_LIMIT,
      now,
      window: setting,
    });
    // Tin thử không hẹn lại: chưa gửi được thì ghi FAILED.
    const status = outcome.status === 'PENDING' ? 'FAILED' : outcome.status;
    await repo.update(message.id, {
      status,
      errorCode: outcome.errorCode ?? null,
      errorMessage: outcome.errorMessage ?? null,
      zaloMsgId: result.outcome === 'SENT' ? result.msgId : null,
      sentAt: result.outcome === 'SENT' ? result.sentAt : null,
    });
    return {
      messageId: message.id,
      status,
      errorCode: outcome.errorCode ?? null,
      errorMessage: outcome.errorMessage ?? null,
    };
  }

  private consumeQuota(userKey: string, now: Date) {
    const since = now.getTime() - HOUR_MS;
    const recent = (this.history.get(userKey) ?? []).filter((t) => t > since);
    if (recent.length >= CARE_TEST_SEND_LIMIT) {
      throw new HttpException(
        `Tối đa ${CARE_TEST_SEND_LIMIT} lần gửi thử mỗi giờ.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    recent.push(now.getTime());
    this.history.set(userKey, recent);
  }
}
