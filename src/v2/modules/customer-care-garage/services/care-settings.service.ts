import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

import { ZaloTokenService } from '@/v2/modules/zalo-oa';
import type { UpdateCareSettingDto } from '../dto/customer-care-settings.dto';
import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import {
  CARE_CAMPAIGNS,
  type CareCampaign,
} from '../entities/customer-care.enums';
import { earliestActiveFrom } from '../helpers/care-anchor.rules';
import { validateTemplateParamMap } from '../helpers/care-template-data';

/** Chiến dịch đã làm xong ở GĐ1; chiến dịch khác chưa cho bật. */
export const CARE_PHASE1_CAMPAIGNS: readonly CareCampaign[] = [
  'THANKS_AFTER_SERVICE',
  'RECEPTION_RECEIVED',
];

export function assertCampaign(key: string): CareCampaign {
  if (!(CARE_CAMPAIGNS as readonly string[]).includes(key)) {
    throw new NotFoundException('Không tìm thấy chiến dịch.');
  }
  return key as CareCampaign;
}

/**
 * Cài đặt chiến dịch (plan 4.0, D13):
 * - Tắt: hủy tin `PENDING` của chiến dịch (`CANCELLED_DISABLED`); tin đã gửi giữ nguyên.
 * - Bật: cần template và kết nối Zalo OK; `active_from` = thời điểm bật (không gửi bù), không lùi quá N + 2 ngày.
 * - Đổi số ngày chỉ áp cho tin xếp sau (tin đã xếp giữ lịch cũ).
 */
@Injectable()
export class CareSettingsService {
  constructor(
    @InjectRepository(CustomerCareSettingGarage)
    private readonly repo: Repository<CustomerCareSettingGarage>,
    private readonly tokens: ZaloTokenService,
  ) {}

  list(): Promise<CustomerCareSettingGarage[]> {
    return this.repo.find({ order: { key: 'ASC' } });
  }

  async get(
    key: string,
    manager?: EntityManager,
  ): Promise<CustomerCareSettingGarage> {
    const campaign = assertCampaign(key);
    const repo = manager
      ? manager.getRepository(CustomerCareSettingGarage)
      : this.repo;
    const row = await repo.findOne({ where: { key: campaign } });
    if (!row) throw new NotFoundException('Không tìm thấy chiến dịch.');
    return row;
  }

  async update(
    key: string,
    dto: UpdateCareSettingDto,
    actorId: string | undefined,
    now = new Date(),
  ): Promise<{
    before: CustomerCareSettingGarage;
    after: CustomerCareSettingGarage;
    cancelledPending: number;
  }> {
    const campaign = assertCampaign(key);
    return this.repo.manager.transaction(async (m) => {
      const repo = m.getRepository(CustomerCareSettingGarage);
      const row = await repo.findOne({
        where: { key: campaign },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('Không tìm thấy chiến dịch.');
      const before = { ...row } as CustomerCareSettingGarage;
      const wasEnabled = row.enabled;

      this.applyFields(row, dto);
      this.validate(row);

      const enabling = !wasEnabled && row.enabled;
      if (enabling) this.assertCanEnable(row);
      if (dto.activeFrom !== undefined || enabling) {
        row.activeFrom = this.resolveActiveFrom(row, dto.activeFrom, now);
      }
      row.updatedBy = actorId ?? null;
      const after = await repo.save(row);

      let cancelledPending = 0;
      if (wasEnabled && !row.enabled) {
        const result = await m
          .createQueryBuilder()
          .update(CustomerCareMessageGarage)
          .set({
            status: 'CANCELLED_DISABLED',
            skipReason: 'Chiến dịch đã tắt',
          })
          .where('campaign = :campaign AND status = :status', {
            campaign,
            status: 'PENDING',
          })
          .execute();
        cancelledPending = result.affected ?? 0;
      }
      return { before, after, cancelledPending };
    });
  }

  private applyFields(
    row: CustomerCareSettingGarage,
    dto: UpdateCareSettingDto,
  ) {
    const fields = [
      'enabled',
      'delayDays',
      'daysBefore',
      'sendHourFrom',
      'sendHourTo',
      'skipSunday',
      'templateId',
      'templateParamMap',
      'dedupeDays',
      'maxPerPhone30d',
      'lowRatingThreshold',
      'lowRatingNotifyUserIds',
    ] as const;
    for (const field of fields) {
      if (dto[field] !== undefined) {
        (row as unknown as Record<string, unknown>)[field] = dto[field];
      }
    }
  }

  private validate(row: CustomerCareSettingGarage) {
    if (row.sendHourFrom >= row.sendHourTo) {
      throw new BadRequestException(
        'Giờ bắt đầu gửi phải nhỏ hơn giờ kết thúc.',
      );
    }
    const mapError = validateTemplateParamMap(row.templateParamMap ?? {});
    if (mapError) throw new BadRequestException(mapError);
  }

  private assertCanEnable(row: CustomerCareSettingGarage) {
    if (!CARE_PHASE1_CAMPAIGNS.includes(row.key)) {
      throw new BadRequestException(
        'Chiến dịch này chưa được triển khai (giai đoạn 2).',
      );
    }
    if (!row.templateId) {
      throw new BadRequestException('Chưa có template ZBS, không thể bật.');
    }
    if (Object.keys(row.templateParamMap ?? {}).length === 0) {
      throw new BadRequestException(
        'Chưa ánh xạ tham số template, không thể bật.',
      );
    }
    if (row.key === 'THANKS_AFTER_SERVICE' && !row.delayDays) {
      throw new BadRequestException('Chưa có số ngày gửi sau giao xe.');
    }
    const status = this.tokens.status;
    if (status !== 'OK') {
      throw new BadRequestException(
        `Kết nối Zalo đang lỗi (${status}), không thể bật.`,
      );
    }
  }

  private resolveActiveFrom(
    row: CustomerCareSettingGarage,
    requested: string | undefined,
    now: Date,
  ): Date {
    if (requested === undefined) return now;
    const activeFrom = new Date(requested);
    const earliest = earliestActiveFrom(now, row.delayDays ?? 0);
    if (activeFrom < earliest) {
      throw new BadRequestException(
        'Mốc áp dụng không được lùi quá N + 2 ngày so với hôm nay.',
      );
    }
    return activeFrom;
  }
}
