import type { EntityManager, Repository } from 'typeorm';

import {
  computeZaloSignature,
  type ZaloHttpClient,
  type ZaloHttpResult,
  type ZaloOaUserClient,
  type ZaloTokenService,
  ZaloZbsClient,
} from '@/v2/modules/zalo-oa';
import { CustomerCareOptOutGarage } from '../entities/customer-care-opt-out-garage.entity';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import type { CareAlertService } from '../services/care-alert.service';
import type {
  CareCaseReaderService,
  CareCaseRow,
} from '../services/care-case-reader.service';
import { CareDispatchService } from '../services/care-dispatch.service';
import { CareEnqueueService } from '../services/care-enqueue.service';
import { CareFeedbackService } from '../services/care-feedback.service';
import { CareOptOutService } from '../services/care-opt-out.service';
import type { CareReceptionNoticeService } from '../services/care-reception-notice.service';
import { CareWebhookService } from '../services/care-webhook.service';
import { CareMemoryDb } from './care-memory-db.testing';

export const CARE_FLOW_APP_ID = 'app-test';
export const CARE_FLOW_OA_SECRET = 'oa-secret-test';
export const CARE_FLOW_PHONE = '84901234567';

/** Thứ Hai 07/12/2026 10:00 giờ VN: trong khung giờ gửi. */
export const CARE_FLOW_NOW = new Date('2026-12-07T03:00:00Z');

export function careCaseRow(over: Partial<CareCaseRow> = {}): CareCaseRow {
  return {
    caseId: 'c1',
    caseCode: 'RO-1',
    licensePlate: '51A-123.45',
    vehicleBrandName: 'Toyota',
    vehicleModelName: 'Vios',
    status: 'COMPLETED',
    isDeleted: false,
    externalDeletedAt: null,
    classification: null,
    accountKey: null,
    excludeFromReports: null,
    // 05/12 11:00 giờ VN; N = 2 → đến hạn 07/12 từ 8h
    caseDeliveredAt: new Date('2026-12-05T04:00:00Z'),
    caseCompletedAt: null,
    receptionDeliveredAt: null,
    customerId: 'gc1',
    customerName: 'Anh Nam',
    customerPhone: '0901234567',
    hasOpenCase: false,
    ...over,
  };
}

interface Call {
  kind: string;
  args: unknown[];
}

/** Body JSON Zalo trả cho một lần gửi template. */
export type ZbsReply = (body: Record<string, unknown>) => unknown;

export const zbsOk: ZbsReply = () => ({
  error: 0,
  data: {
    msg_id: `zmsg-${Math.random().toString(36).slice(2, 8)}`,
    sent_time: String(CARE_FLOW_NOW.getTime()),
  },
});

/**
 * Dựng các service thật của chăm sóc khách (xếp tin, gửi, webhook, đánh giá, cờ không nhận tin)
 * trên `CareMemoryDb`; chỉ giả HTTP Zalo, token, đọc phiếu RO và thông báo.
 */
export function buildCareFlow(
  opts: {
    cases?: CareCaseRow[];
    sharedPhone?: string | null;
    reply?: ZbsReply;
  } = {},
) {
  const db = new CareMemoryDb();
  db.settings.push({
    id: 's1',
    key: 'THANKS_AFTER_SERVICE',
    enabled: true,
    delayDays: 2,
    daysBefore: null,
    sendHourFrom: 8,
    sendHourTo: 20,
    skipSunday: false,
    templateId: '678505',
    templateParamMap: { customer_name: 'customerName', plate: 'licensePlate' },
    activeFrom: null,
    dedupeDays: 30,
    maxPerPhone30d: 3,
    lowRatingThreshold: 3,
    lowRatingNotifyUserIds: ['manager1'],
  });
  const cases = opts.cases ?? [careCaseRow()];

  const calls: Call[] = [];
  const zaloRequests: Record<string, unknown>[] = [];
  const http = {
    request: async (
      _url: string,
      init: RequestInit,
    ): Promise<ZaloHttpResult> => {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      zaloRequests.push(body);
      return {
        kind: 'response',
        status: 200,
        body: (opts.reply ?? zbsOk)(body),
      };
    },
  } as unknown as ZaloHttpClient;
  const tokens = {
    config: {
      appId: CARE_FLOW_APP_ID,
      oaSecretKey: CARE_FLOW_OA_SECRET,
      sendMode: 'development',
      devAllowedPhones: [CARE_FLOW_PHONE],
    },
    status: 'OK',
    getAccessToken: async () => 'access-token-test',
    refresh: async () => false,
    getConnectionInfo: () => ({ lastError: null }),
  } as unknown as ZaloTokenService;
  const zbs = new ZaloZbsClient(http, tokens);

  const reader = {
    findThanksCandidates: async () => cases,
    findCase: async (_m: EntityManager, id: string) =>
      cases.find((c) => c.caseId === id) ?? null,
    countForFrequency: async (
      _m: EntityManager,
      input: { phone: string; campaign: string; excludeId?: string | null },
    ) => {
      const mine = db.messages.filter(
        (m) => m.phone === input.phone && m.id !== input.excludeId,
      );
      const counted = ['SENDING', 'SENT', 'DELIVERED', 'UNKNOWN'];
      const same = mine.filter(
        (m) =>
          m.campaign === input.campaign &&
          [...counted, 'PENDING'].includes(m.status as string),
      );
      return {
        sentLast30d: mine.filter(
          (m) => m.campaign !== 'TEST' && counted.includes(m.status as string),
        ).length,
        sameCampaignWithinDedupe: same.length,
        lastSameCampaignId: (same[0]?.id as string) ?? null,
      };
    },
  } as unknown as CareCaseReaderService;

  const record =
    (kind: string) =>
    async (...args: unknown[]) => {
      calls.push({ kind, args });
    };
  const alerts = {
    alert: record('alert'),
    reset: () => undefined,
    notifyUsers: record('notifyUsers'),
    notifyAdmins: record('notifyAdmins'),
  } as unknown as CareAlertService;
  const receptionNotice = {
    recheck: () => {
      throw new Error('Không dùng trong luồng cảm ơn');
    },
  } as unknown as CareReceptionNoticeService;
  const users = {
    findSharedPhone: async () => opts.sharedPhone ?? null,
  } as unknown as ZaloOaUserClient;

  const ds = db.dataSource;
  const optOuts = new CareOptOutService(
    db.repo(
      CustomerCareOptOutGarage,
    ) as unknown as Repository<CustomerCareOptOutGarage>,
  );
  const feedbacks = new CareFeedbackService(ds, alerts);
  return {
    db,
    calls,
    zaloRequests,
    optOuts,
    feedbacks,
    enqueue: new CareEnqueueService(ds, reader, optOuts),
    dispatch: new CareDispatchService(
      ds,
      zbs,
      tokens,
      reader,
      optOuts,
      alerts,
      receptionNotice,
    ),
    webhook: new CareWebhookService(
      ds,
      tokens,
      users,
      feedbacks,
      optOuts,
      alerts,
    ),
    setting: () =>
      db.settings.find(
        (s) => s.key === 'THANKS_AFTER_SERVICE',
      ) as unknown as CustomerCareSettingGarage,
  };
}

/** Body webhook có chữ ký đúng như Zalo gửi. */
export function signedWebhook(body: Record<string, unknown>) {
  const timestamp = String(CARE_FLOW_NOW.getTime());
  const raw = JSON.stringify({ app_id: CARE_FLOW_APP_ID, timestamp, ...body });
  const header = `mac=${computeZaloSignature(CARE_FLOW_APP_ID, raw, timestamp, CARE_FLOW_OA_SECRET)}`;
  return { raw, header };
}
