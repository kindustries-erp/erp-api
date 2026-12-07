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
import {
  expiresAt,
  resolveAnchor,
  scheduleThanks,
  thanksAnchorRange,
} from '../helpers/care-anchor.rules';
import { pickLatestPerPhone } from '../helpers/care-candidate.rules';
import { decideFrequency } from '../helpers/care-frequency.rules';
import {
  CareCaseReaderService,
  type CareCaseRow,
} from './care-case-reader.service';
import { CareOptOutService } from './care-opt-out.service';

/** Khóa advisory để chỉ một luồng xếp tin cảm ơn tại một thời điểm. */
export const CARE_ENQUEUE_LOCK_KEY = 72_031_001;

export interface EnqueueSummary {
  enabled: boolean;
  candidates: number;
  pending: number;
  skipped: Partial<Record<CareMessageStatus, number>>;
  postponed: number;
}

interface Planned {
  row: CareCaseRow;
  phone: string | null;
  anchorAt: Date;
  anchorSource: CustomerCareMessageGarage['anchorSource'];
  status: CareMessageStatus;
  skipReason: string | null;
  dedupeOfCaseId?: string;
  dedupeOfMessageId?: string | null;
}

/**
 * Xếp tin cảm ơn sau dịch vụ (plan 4.1): mỗi phiếu đến hạn tạo 1 dòng `customer_care_messages_garage`
 * với `dedupe_key = THANKS:<case_id>`. Phiếu không gửi cũng ghi dòng `SKIPPED_*` để báo cáo.
 * Khách còn phiếu đang mở thì hoãn (chưa tạo dòng, lần chạy sau xét lại trong hạn N + 2).
 */
@Injectable()
export class CareEnqueueService {
  private readonly logger = new Logger(CareEnqueueService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly reader: CareCaseReaderService,
    private readonly optOuts: CareOptOutService,
  ) {}

  async enqueueThanks(now = new Date()): Promise<EnqueueSummary> {
    return this.dataSource.transaction(async (m) => {
      const summary: EnqueueSummary = {
        enabled: false,
        candidates: 0,
        pending: 0,
        skipped: {},
        postponed: 0,
      };
      const [{ locked }]: { locked: boolean }[] = await m.query(
        'SELECT pg_try_advisory_xact_lock($1) AS locked',
        [CARE_ENQUEUE_LOCK_KEY],
      );
      if (!locked) {
        this.logger.warn('Đang có luồng khác xếp tin cảm ơn, bỏ qua.');
        return summary;
      }
      const setting = await m
        .getRepository(CustomerCareSettingGarage)
        .findOne({ where: { key: 'THANKS_AFTER_SERVICE' } });
      if (!setting?.enabled || !setting.delayDays) return summary;
      summary.enabled = true;

      const rows = await this.reader.findThanksCandidates(
        m,
        thanksAnchorRange(now, setting.delayDays, setting.activeFrom),
      );
      summary.candidates = rows.length;
      const planned: Planned[] = [];
      for (const row of rows) {
        const plan = await this.plan(m, row, setting, now);
        if (plan) planned.push(plan);
        else summary.postponed += 1;
      }
      this.applySameBatchDedupe(planned);
      await this.persist(m, planned, setting, now, summary);
      this.logger.log(
        `Xếp tin cảm ơn: ${summary.pending} chờ gửi / ${summary.candidates} phiếu, hoãn ${summary.postponed}.`,
      );
      return summary;
    });
  }

  /** Quyết định cho một phiếu; `null` = hoãn (khách còn phiếu đang mở). */
  private async plan(
    m: EntityManager,
    row: CareCaseRow,
    setting: CustomerCareSettingGarage,
    now: Date,
  ): Promise<Planned | null> {
    const anchor = resolveAnchor(row);
    if (!anchor) return null;
    const base = {
      row,
      anchorAt: anchor.anchorAt,
      anchorSource: anchor.anchorSource,
    };
    if (!row.customerId) {
      return {
        ...base,
        phone: null,
        status: 'SKIPPED_NO_CUSTOMER',
        skipReason: 'Phiếu chưa gắn khách garage',
      };
    }
    const phone = normalizeVnPhone(row.customerPhone);
    if (!phone || !isVnMobile(phone)) {
      return {
        ...base,
        phone,
        status: 'SKIPPED_INVALID_PHONE',
        skipReason: 'SĐT khách không phải số di động hợp lệ',
      };
    }
    if (row.hasOpenCase) return null;
    if (await this.optOuts.isOptedOut(phone, m)) {
      return {
        ...base,
        phone,
        status: 'SKIPPED_OPT_OUT',
        skipReason: 'Khách có cờ không nhận tin',
      };
    }
    const counts = await this.reader.countForFrequency(m, {
      phone,
      campaign: 'THANKS_AFTER_SERVICE',
      dedupeDays: setting.dedupeDays,
      now,
    });
    const decision = decideFrequency({
      sentLast30d: counts.sentLast30d,
      maxPer30d: setting.maxPerPhone30d,
      sameCampaignWithinDedupe: counts.sameCampaignWithinDedupe,
    });
    if (decision === 'SKIPPED_DEDUPE') {
      return {
        ...base,
        phone,
        status: 'SKIPPED_DEDUPE',
        skipReason: `Đã có tin cảm ơn cho SĐT trong ${setting.dedupeDays} ngày`,
        dedupeOfMessageId: counts.lastSameCampaignId,
      };
    }
    if (decision === 'SKIPPED_FREQUENCY') {
      return {
        ...base,
        phone,
        status: 'SKIPPED_FREQUENCY',
        skipReason: `Đủ ${setting.maxPerPhone30d} tin/30 ngày cho SĐT`,
      };
    }
    return { ...base, phone, status: 'PENDING', skipReason: null };
  }

  /** Cùng SĐT nhiều phiếu trong lô: gửi cho phiếu giao sau cùng, còn lại `SKIPPED_DEDUPE`. */
  private applySameBatchDedupe(planned: Planned[]) {
    const pending = planned.filter((p) => p.status === 'PENDING');
    const winners = pickLatestPerPhone(
      pending.map((p) => ({
        caseId: p.row.caseId,
        phone: p.phone as string,
        anchorAt: p.anchorAt,
      })),
    );
    for (const p of pending) {
      const winner = winners.get(p.row.caseId);
      if (winner && winner !== p.row.caseId) {
        p.status = 'SKIPPED_DEDUPE';
        p.skipReason = 'Cùng SĐT với phiếu giao sau trong cùng đợt';
        p.dedupeOfCaseId = winner;
      }
    }
  }

  private async persist(
    m: EntityManager,
    planned: Planned[],
    setting: CustomerCareSettingGarage,
    now: Date,
    summary: EnqueueSummary,
  ) {
    const repo = m.getRepository(CustomerCareMessageGarage);
    const idByCase = new Map<string, string>();
    // Tin chờ gửi trước, để tin bị gộp trỏ được về id của tin chờ gửi.
    const ordered = [
      ...planned.filter((p) => p.status === 'PENDING'),
      ...planned.filter((p) => p.status !== 'PENDING'),
    ];
    for (const p of ordered) {
      const delayDays = setting.delayDays as number;
      const result = await repo
        .createQueryBuilder()
        .insert()
        .values({
          campaign: 'THANKS_AFTER_SERVICE',
          caseId: p.row.caseId,
          customerId: p.row.customerId,
          phone: p.phone,
          dedupeKey: `THANKS:${p.row.caseId}`,
          anchorAt: p.anchorAt,
          anchorSource: p.anchorSource,
          scheduledAt:
            p.status === 'PENDING'
              ? scheduleThanks(p.anchorAt, delayDays, setting, now)
              : now,
          status: p.status,
          skipReason: p.skipReason,
          dedupeOfMessageId:
            p.dedupeOfMessageId ??
            (p.dedupeOfCaseId
              ? (idByCase.get(p.dedupeOfCaseId) ?? null)
              : null),
          templateId: setting.templateId,
          extraData: {
            expiresAt: expiresAt(p.anchorAt, delayDays).toISOString(),
            delayDays,
          },
        })
        .orIgnore()
        .returning(['id'])
        .execute();
      const id = (result.raw as { id: string }[])[0]?.id;
      if (!id) continue;
      idByCase.set(p.row.caseId, id);
      if (p.status === 'PENDING') summary.pending += 1;
      else summary.skipped[p.status] = (summary.skipped[p.status] ?? 0) + 1;
    }
  }
}
