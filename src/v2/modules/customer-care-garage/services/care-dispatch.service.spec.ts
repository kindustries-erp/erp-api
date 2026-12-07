import type { DataSource } from 'typeorm';

import type {
  ZaloTokenService,
  ZaloZbsClient,
  ZbsSendResult,
} from '@/v2/modules/zalo-oa';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import type { CareAlertService } from './care-alert.service';
import type {
  CareCaseReaderService,
  CareCaseRow,
} from './care-case-reader.service';
import type { CareReceptionNoticeService } from './care-reception-notice.service';
import { CareDispatchService } from './care-dispatch.service';
import type { CareOptOutService } from './care-opt-out.service';

/** Thứ Hai 07/12/2026 10:00 giờ VN: trong khung giờ gửi. */
const NOW = new Date('2026-12-07T03:00:00Z');

const setting = {
  key: 'THANKS_AFTER_SERVICE',
  enabled: true,
  delayDays: 3,
  sendHourFrom: 8,
  sendHourTo: 21,
  skipSunday: true,
  templateId: '678505',
  templateParamMap: { customer_name: 'customerName', plate: 'licensePlate' },
  dedupeDays: 7,
  maxPerPhone30d: 2,
} as unknown as CustomerCareSettingGarage;

function caseRow(over: Partial<CareCaseRow> = {}): CareCaseRow {
  return {
    caseId: 'c1',
    caseCode: 'RO-1',
    licensePlate: '51A-12345',
    vehicleBrandName: null,
    vehicleModelName: null,
    status: 'COMPLETED',
    isDeleted: false,
    externalDeletedAt: null,
    classification: null,
    accountKey: null,
    excludeFromReports: null,
    caseDeliveredAt: null,
    caseCompletedAt: null,
    receptionDeliveredAt: null,
    customerId: 'gc1',
    customerName: 'Anh Nam',
    customerPhone: '0901234567',
    hasOpenCase: false,
    ...over,
  };
}

function message(id: string) {
  return {
    id,
    campaign: 'THANKS_AFTER_SERVICE',
    caseId: 'c1',
    customerId: 'gc1',
    status: 'PENDING',
    attempts: 0,
    templateId: '678505',
    trackingId: `trk${id}`,
    anchorAt: new Date('2026-12-04T03:00:00Z'),
  };
}

function chain(result: unknown) {
  const qb: Record<string, jest.Mock> = {};
  for (const k of [
    'update',
    'set',
    'where',
    'andWhere',
    'whereInIds',
    'orderBy',
    'limit',
    'setLock',
    'setOnLocked',
  ]) {
    qb[k] = jest.fn().mockReturnValue(qb);
  }
  qb.getMany = jest.fn().mockResolvedValue(result);
  qb.execute = jest.fn().mockResolvedValue({ affected: 1 });
  return qb;
}

function setup(opts: {
  claimed: ReturnType<typeof message>[];
  send?: jest.Mock;
  row?: CareCaseRow;
  tokenStatus?: string;
  enabled?: boolean;
  /** Cài đặt đang bật (mặc định: chỉ tin cảm ơn). */
  settings?: object[];
  receptionCheck?: unknown;
  /** Kết quả `findOne` tin (gửi ngay): lần đầu là tin trước khi gửi, lần sau là tin đã lưu. */
  found?: (Record<string, unknown> | null)[];
}) {
  const messageFindOne = jest.fn();
  for (const f of opts.found ?? []) messageFindOne.mockResolvedValueOnce(f);
  const claimQb = chain(opts.claimed);
  const updates: Record<string, unknown>[] = [];
  const writeQb = chain([]);
  writeQb.set.mockImplementation((v: Record<string, unknown>) => {
    updates.push(v);
    return writeQb;
  });
  const manager = {
    getRepository: () => ({ createQueryBuilder: () => claimQb }),
    createQueryBuilder: () => chain([]),
  };
  const dataSource = {
    manager,
    query: jest.fn(async (sql: string) =>
      sql.includes('SELECT COUNT') ? [{ count: '0' }] : [[], 0],
    ),
    getRepository: jest.fn((entity) =>
      entity === CustomerCareSettingGarage
        ? {
            find: jest
              .fn()
              .mockResolvedValue(
                opts.enabled === false ? [] : (opts.settings ?? [setting]),
              ),
            findOne: jest
              .fn()
              .mockResolvedValue(
                opts.enabled === false
                  ? { ...setting, enabled: false }
                  : (opts.settings?.[0] ?? setting),
              ),
          }
        : { findOne: messageFindOne },
    ),
    transaction: jest.fn(async (cb) => cb(manager)),
    createQueryBuilder: () => writeQb,
  } as unknown as DataSource;
  const send =
    opts.send ??
    jest.fn().mockResolvedValue({
      outcome: 'SENT',
      msgId: 'zmsg1',
      sentAt: NOW,
      remainingQuota: 100,
    } satisfies ZbsSendResult);
  const zbs = { sendTemplate: send } as unknown as ZaloZbsClient;
  const tokens = {
    status: opts.tokenStatus ?? 'OK',
    getConnectionInfo: () => ({ lastError: 'x' }),
  } as unknown as ZaloTokenService;
  const reader = {
    findCase: jest.fn().mockResolvedValue(opts.row ?? caseRow()),
    countForFrequency: jest
      .fn()
      .mockResolvedValue({ sentLast30d: 0, sameCampaignWithinDedupe: 0 }),
  } as unknown as CareCaseReaderService;
  const optOuts = {
    isOptedOut: jest.fn().mockResolvedValue(false),
    flagPhone: jest.fn(),
  } as unknown as CareOptOutService;
  const alerts = {
    alert: jest.fn(),
    reset: jest.fn(),
  } as unknown as CareAlertService;
  const receptionNotice = {
    recheck: jest.fn().mockResolvedValue(
      opts.receptionCheck ?? {
        ok: true,
        phone: '84912345678',
        templateData: { reception_no: 'TN-1' },
      },
    ),
  } as unknown as CareReceptionNoticeService;
  const service = new CareDispatchService(
    dataSource,
    zbs,
    tokens,
    reader,
    optOuts,
    alerts,
    receptionNotice,
  );
  return { service, send, updates, alerts, claimQb, receptionNotice };
}

describe('CareDispatchService.dispatchDue', () => {
  it('gửi tin đến hạn: SĐT chuẩn 84, tham số template, ghi SENT và msg_id', async () => {
    const { service, send, updates } = setup({ claimed: [message('m1')] });
    const summary = await service.dispatchDue(NOW);
    expect(summary).toMatchObject({ claimed: 1, sent: 1, stopped: false });
    expect(send).toHaveBeenCalledWith({
      phone: '84901234567',
      templateId: '678505',
      templateData: { customer_name: 'Anh Nam', plate: '51A-12345' },
      trackingId: 'trkm1',
    });
    expect(updates).toContainEqual(
      expect.objectContaining({ status: 'SENT', zaloMsgId: 'zmsg1' }),
    );
  });

  it('nhận lô bằng FOR UPDATE SKIP LOCKED', async () => {
    const { service, claimQb } = setup({ claimed: [message('m1')] });
    await service.dispatchDue(NOW);
    expect(claimQb.setLock).toHaveBeenCalledWith('pessimistic_write');
    expect(claimQb.setOnLocked).toHaveBeenCalledWith('skip_locked');
  });

  it('phiếu không còn hoàn thành: CANCELLED_STALE, không gọi Zalo', async () => {
    const { service, send, updates } = setup({
      claimed: [message('m1')],
      row: caseRow({ status: 'IN_PROGRESS' }),
    });
    await service.dispatchDue(NOW);
    expect(send).not.toHaveBeenCalled();
    expect(updates).toContainEqual(
      expect.objectContaining({ status: 'CANCELLED_STALE' }),
    );
  });

  it('phiếu thuộc nhóm loại trừ (ký gửi nội bộ): CANCELLED_STALE', async () => {
    const { service, send } = setup({
      claimed: [message('m1')],
      row: caseRow({ classification: 'KY_GUI_NOI_BO' }),
    });
    await service.dispatchDue(NOW);
    expect(send).not.toHaveBeenCalled();
  });

  it('lỗi token dừng lô, trả các tin còn lại về PENDING và báo admin', async () => {
    const send = jest.fn().mockResolvedValue({
      outcome: 'NOT_SENT',
      reason: 'TOKEN_UNAVAILABLE',
      message: 'no token',
    });
    const { service, updates, alerts } = setup({
      claimed: [message('m1'), message('m2'), message('m3')],
      send,
    });
    const summary = await service.dispatchDue(NOW);
    expect(summary.stopped).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(updates.filter((u) => u.status === 'PENDING')).toHaveLength(2);
    expect(alerts.alert).toHaveBeenCalledWith('TOKEN', expect.anything());
  });

  it('chiến dịch tắt hoặc token lỗi: không nhận lô', async () => {
    const off = setup({ claimed: [message('m1')], enabled: false });
    expect((await off.service.dispatchDue(NOW)).claimed).toBe(0);
    const bad = setup({
      claimed: [message('m1')],
      tokenStatus: 'TOKEN_INVALID',
    });
    const summary = await bad.service.dispatchDue(NOW);
    expect(summary).toMatchObject({ claimed: 0, stopped: true });
    expect(bad.send).not.toHaveBeenCalled();
  });

  it('ngoài khung giờ gửi (Chủ nhật): không nhận lô', async () => {
    const { service, send } = setup({ claimed: [message('m1')] });
    const sunday = new Date('2026-12-06T03:00:00Z');
    expect((await service.dispatchDue(sunday)).claimed).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('tin xác nhận nhận xe: kiểm lại qua CareReceptionNoticeService, gửi theo template của chiến dịch', async () => {
    const reception = {
      ...setting,
      key: 'RECEPTION_RECEIVED',
      templateId: '678505',
    };
    const msg = {
      ...message('m9'),
      campaign: 'RECEPTION_RECEIVED',
      caseId: '',
    };
    const { service, send, receptionNotice, claimQb } = setup({
      claimed: [msg],
      settings: [reception],
    });
    const summary = await service.dispatchDue(NOW);
    expect(summary).toMatchObject({ claimed: 1, sent: 1 });
    expect(claimQb.andWhere).toHaveBeenCalledWith('msg.campaign = :campaign', {
      campaign: 'RECEPTION_RECEIVED',
    });
    expect(receptionNotice.recheck).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'm9', status: 'SENDING' }),
      reception,
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        phone: '84912345678',
        templateData: { reception_no: 'TN-1' },
      }),
    );
  });

  it('hai chiến dịch cùng bật: nhận lô lần lượt từng chiến dịch', async () => {
    const reception = { ...setting, key: 'RECEPTION_RECEIVED' };
    const { service, claimQb } = setup({
      claimed: [],
      settings: [reception, setting],
    });
    await service.dispatchDue(NOW);
    const campaigns = claimQb.andWhere.mock.calls
      .filter((c: unknown[]) => c[0] === 'msg.campaign = :campaign')
      .map((c: unknown[]) => (c[1] as { campaign: string }).campaign);
    expect(campaigns).toEqual(['RECEPTION_RECEIVED', 'THANKS_AFTER_SERVICE']);
  });
});

describe('CareDispatchService.sendNow', () => {
  const pending = () => ({
    ...message('m1'),
    errorCode: null,
    errorMessage: null,
    skipReason: null,
  });

  it('gửi ngay tin PENDING: chỉ khóa đúng tin đó, bỏ qua scheduledAt, trả trạng thái đã lưu', async () => {
    const { service, send, claimQb } = setup({
      claimed: [message('m1')],
      found: [pending(), { ...pending(), status: 'SENT' }],
    });
    await expect(service.sendNow('m1', NOW)).resolves.toEqual({
      id: 'm1',
      status: 'SENT',
      errorCode: null,
      errorMessage: null,
      skipReason: null,
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(claimQb.andWhere).toHaveBeenCalledWith('msg.id = :onlyId', {
      onlyId: 'm1',
    });
    expect(claimQb.andWhere).not.toHaveBeenCalledWith(
      'msg.scheduledAt <= :now',
      expect.anything(),
    );
    expect(claimQb.setOnLocked).toHaveBeenCalledWith('skip_locked');
  });

  it('Zalo trả lỗi (-131 template chưa duyệt): trả mã lỗi từ bản ghi đã lưu', async () => {
    const { service } = setup({
      claimed: [message('m1')],
      send: jest.fn().mockResolvedValue({
        outcome: 'ZALO_ERROR',
        code: -131,
        message: 'Template not approved',
      }),
      found: [
        pending(),
        {
          ...pending(),
          status: 'FAILED',
          errorCode: -131,
          errorMessage: 'Template not approved',
        },
      ],
    });
    await expect(service.sendNow('m1', NOW)).resolves.toMatchObject({
      status: 'FAILED',
      errorCode: -131,
    });
  });

  it('không có tin: 404; tin không còn PENDING: 409', async () => {
    const { service, send } = setup({
      claimed: [],
      found: [null, { ...pending(), status: 'SENT' }],
    });
    await expect(service.sendNow('x', NOW)).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.sendNow('m1', NOW)).rejects.toMatchObject({
      status: 409,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('chiến dịch tắt, ngoài khung giờ, token lỗi: 409 và không gửi', async () => {
    const off = setup({
      claimed: [message('m1')],
      enabled: false,
      found: [pending()],
    });
    await expect(off.service.sendNow('m1', NOW)).rejects.toThrow(
      'Chiến dịch đang tắt',
    );

    const night = setup({ claimed: [message('m1')], found: [pending()] });
    // 22:00 giờ VN thứ Hai
    await expect(
      night.service.sendNow('m1', new Date('2026-12-07T15:00:00Z')),
    ).rejects.toThrow('Ngoài khung giờ gửi (8h–21h, không gửi Chủ nhật)');

    const token = setup({
      claimed: [message('m1')],
      tokenStatus: 'TOKEN_INVALID',
      found: [pending()],
    });
    await expect(token.service.sendNow('m1', NOW)).rejects.toThrow(
      'Kết nối Zalo OA chưa sẵn sàng',
    );

    for (const s of [off, night, token]) expect(s.send).not.toHaveBeenCalled();
  });

  it('job khác đang giữ tin (SKIP LOCKED không nhận được): 409', async () => {
    const { service, send } = setup({ claimed: [], found: [pending()] });
    await expect(service.sendNow('m1', NOW)).rejects.toThrow(
      'Tin đang được gửi hoặc đã đổi trạng thái',
    );
    expect(send).not.toHaveBeenCalled();
  });
});
