import type { DataSource } from 'typeorm';

import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import type {
  CareCaseReaderService,
  CareCaseRow,
} from './care-case-reader.service';
import { CareEnqueueService } from './care-enqueue.service';
import type { CareOptOutService } from './care-opt-out.service';

const NOW = new Date('2026-12-07T03:00:00Z'); // 10:00 giờ VN

const setting = {
  key: 'THANKS_AFTER_SERVICE',
  enabled: true,
  delayDays: 2,
  activeFrom: null,
  sendHourFrom: 8,
  sendHourTo: 20,
  skipSunday: false,
  dedupeDays: 30,
  maxPerPhone30d: 3,
  templateId: '678505',
};

function row(over: Partial<CareCaseRow> = {}): CareCaseRow {
  return {
    caseId: 'c1',
    caseCode: 'RO-1',
    licensePlate: '51A-111.11',
    vehicleBrandName: null,
    vehicleModelName: null,
    status: 'COMPLETED',
    isDeleted: false,
    externalDeletedAt: null,
    classification: null,
    accountKey: null,
    excludeFromReports: null,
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

function setup(opts: {
  rows: CareCaseRow[];
  locked?: boolean;
  setting?: Partial<typeof setting> | null;
  optedOut?: string[];
  counts?: {
    sentLast30d?: number;
    sameCampaignWithinDedupe?: number;
    lastSameCampaignId?: string | null;
  };
  /** caseId đã có dòng (orIgnore bỏ qua). */
  existing?: string[];
}) {
  const inserted: Record<string, unknown>[] = [];
  let seq = 0;
  const insertQb = {
    insert: jest.fn().mockReturnThis(),
    values: jest.fn((v: Record<string, unknown>) => {
      insertQb.current = v;
      return insertQb;
    }),
    orIgnore: jest.fn().mockReturnThis(),
    returning: jest.fn().mockReturnThis(),
    execute: jest.fn(async () => {
      const v = insertQb.current as { caseId: string };
      if (opts.existing?.includes(v.caseId)) return { raw: [] };
      inserted.push(v);
      seq += 1;
      return { raw: [{ id: `msg${seq}` }] };
    }),
    current: {} as Record<string, unknown>,
  };
  const manager = {
    query: jest.fn().mockResolvedValue([{ locked: opts.locked ?? true }]),
    getRepository: (entity: unknown) => {
      if (entity === CustomerCareSettingGarage) {
        return {
          findOne: jest
            .fn()
            .mockResolvedValue(
              opts.setting === null ? null : { ...setting, ...opts.setting },
            ),
        };
      }
      if (entity === CustomerCareMessageGarage) {
        return { createQueryBuilder: () => insertQb };
      }
      throw new Error('repo không mong đợi');
    },
  };
  const dataSource = {
    transaction: jest.fn((cb: (m: unknown) => unknown) => cb(manager)),
  } as unknown as DataSource;
  const reader = {
    findThanksCandidates: jest.fn().mockResolvedValue(opts.rows),
    countForFrequency: jest.fn().mockResolvedValue({
      sentLast30d: 0,
      sameCampaignWithinDedupe: 0,
      lastSameCampaignId: null,
      ...opts.counts,
    }),
  } as unknown as CareCaseReaderService;
  const optOuts = {
    isOptedOut: jest.fn(async (phone: string) =>
      (opts.optedOut ?? []).includes(phone),
    ),
  } as unknown as CareOptOutService;
  return {
    service: new CareEnqueueService(dataSource, reader, optOuts),
    inserted,
    reader,
  };
}

describe('CareEnqueueService.enqueueThanks', () => {
  it('phiếu đạt điều kiện: tạo tin PENDING, dedupe_key theo phiếu, hẹn trong khung giờ', async () => {
    const { service, inserted } = setup({ rows: [row()] });
    const summary = await service.enqueueThanks(NOW);
    expect(summary).toMatchObject({ enabled: true, candidates: 1, pending: 1 });
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      campaign: 'THANKS_AFTER_SERVICE',
      caseId: 'c1',
      phone: '84901234567',
      dedupeKey: 'THANKS:c1',
      status: 'PENDING',
      anchorSource: 'CASE_DELIVERED',
      templateId: '678505',
    });
    expect((inserted[0].scheduledAt as Date).getTime()).toBeGreaterThanOrEqual(
      NOW.getTime(),
    );
  });

  it('chiến dịch tắt hoặc chưa có cài đặt: không xếp tin', async () => {
    const off = setup({ rows: [row()], setting: { enabled: false } });
    await expect(off.service.enqueueThanks(NOW)).resolves.toMatchObject({
      enabled: false,
      pending: 0,
    });
    expect(off.reader.findThanksCandidates).not.toHaveBeenCalled();
    const none = setup({ rows: [row()], setting: null });
    await expect(none.service.enqueueThanks(NOW)).resolves.toMatchObject({
      enabled: false,
    });
  });

  it('luồng khác đang giữ khóa: bỏ qua, không đọc phiếu', async () => {
    const { service, reader, inserted } = setup({
      rows: [row()],
      locked: false,
    });
    await service.enqueueThanks(NOW);
    expect(reader.findThanksCandidates).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
  });

  it('ghi dòng SKIPPED_* cho phiếu không gửi được', async () => {
    const { service, inserted } = setup({
      rows: [
        row({ caseId: 'noCustomer', customerId: null }),
        row({ caseId: 'landline', customerPhone: '02838123456' }),
        row({ caseId: 'optOut', customerPhone: '0912345678' }),
      ],
      optedOut: ['84912345678'],
    });
    const summary = await service.enqueueThanks(NOW);
    expect(summary.pending).toBe(0);
    expect(summary.skipped).toEqual({
      SKIPPED_NO_CUSTOMER: 1,
      SKIPPED_INVALID_PHONE: 1,
      SKIPPED_OPT_OUT: 1,
    });
    expect(inserted.map((v) => [v.caseId, v.status])).toEqual([
      ['noCustomer', 'SKIPPED_NO_CUSTOMER'],
      ['landline', 'SKIPPED_INVALID_PHONE'],
      ['optOut', 'SKIPPED_OPT_OUT'],
    ]);
  });

  it('khách còn phiếu đang mở hoặc chưa có mốc giao xe: hoãn, không tạo dòng', async () => {
    const { service, inserted } = setup({
      rows: [
        row({ caseId: 'open', hasOpenCase: true }),
        row({ caseId: 'noAnchor', caseDeliveredAt: null }),
      ],
    });
    const summary = await service.enqueueThanks(NOW);
    expect(summary.postponed).toBe(2);
    expect(inserted).toHaveLength(0);
  });

  it('đã có tin cảm ơn trong số ngày khử trùng: SKIPPED_DEDUPE trỏ về tin cũ', async () => {
    const { service, inserted } = setup({
      rows: [row()],
      counts: { sameCampaignWithinDedupe: 1, lastSameCampaignId: 'old1' },
    });
    await service.enqueueThanks(NOW);
    expect(inserted[0]).toMatchObject({
      status: 'SKIPPED_DEDUPE',
      dedupeOfMessageId: 'old1',
    });
  });

  it('đủ số tin trong 30 ngày: SKIPPED_FREQUENCY', async () => {
    const { service, inserted } = setup({
      rows: [row()],
      counts: { sentLast30d: 3 },
    });
    await service.enqueueThanks(NOW);
    expect(inserted[0]).toMatchObject({ status: 'SKIPPED_FREQUENCY' });
  });

  it('cùng SĐT nhiều phiếu trong lô: chỉ gửi phiếu giao sau cùng, phiếu kia trỏ về tin đó', async () => {
    const { service, inserted } = setup({
      rows: [
        row({
          caseId: 'early',
          caseDeliveredAt: new Date('2026-12-04T04:00:00Z'),
        }),
        row({
          caseId: 'late',
          caseDeliveredAt: new Date('2026-12-05T04:00:00Z'),
        }),
      ],
    });
    const summary = await service.enqueueThanks(NOW);
    expect(summary.pending).toBe(1);
    const late = inserted.find((v) => v.caseId === 'late');
    const early = inserted.find((v) => v.caseId === 'early');
    expect(late).toMatchObject({ status: 'PENDING' });
    expect(early).toMatchObject({
      status: 'SKIPPED_DEDUPE',
      dedupeOfMessageId: 'msg1',
    });
  });

  it('phiếu đã có dòng (chạy lại): không đếm trùng', async () => {
    const { service } = setup({ rows: [row()], existing: ['c1'] });
    const summary = await service.enqueueThanks(NOW);
    expect(summary.pending).toBe(0);
    expect(summary.skipped).toEqual({});
  });
});
