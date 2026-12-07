import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { DataSource } from 'typeorm';

import {
  computeZaloSignature,
  type ZaloOaUserClient,
  type ZaloTokenService,
} from '@/v2/modules/zalo-oa';
import type { CareAlertService } from './care-alert.service';
import type { CareFeedbackService } from './care-feedback.service';
import type { CareOptOutService } from './care-opt-out.service';
import { CareWebhookService } from './care-webhook.service';

const config = { appId: 'app1', oaSecretKey: 'oa-secret-test' };

function signed(body: Record<string, unknown>) {
  const timestamp = '1733540000000';
  const raw = JSON.stringify({ app_id: 'app1', timestamp, ...body });
  const header = `mac=${computeZaloSignature('app1', raw, timestamp, config.oaSecretKey)}`;
  return { raw, header };
}

function setup(opts: { affected?: number; sharedPhone?: string | null } = {}) {
  const sets: Record<string, unknown>[] = [];
  const qb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn((v: Record<string, unknown>) => {
      sets.push(v);
      return qb;
    }),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: opts.affected ?? 1 }),
  };
  const dataSource = {
    createQueryBuilder: () => qb,
    transaction: jest.fn(async (cb) => cb({})),
    getRepository: () => ({
      findOne: jest.fn().mockResolvedValue({ lowRatingNotifyUserIds: ['u9'] }),
    }),
  } as unknown as DataSource;
  const tokens = { config } as unknown as ZaloTokenService;
  const users = {
    findSharedPhone: jest.fn().mockResolvedValue(opts.sharedPhone ?? null),
  } as unknown as ZaloOaUserClient;
  const feedbacks = {
    record: jest.fn().mockResolvedValue({ id: 'f1' }),
  } as unknown as CareFeedbackService;
  const optOuts = {
    flagZaloUser: jest.fn(),
    flagPhone: jest.fn(),
  } as unknown as CareOptOutService;
  const alerts = { alert: jest.fn() } as unknown as CareAlertService;
  const service = new CareWebhookService(
    dataSource,
    tokens,
    users,
    feedbacks,
    optOuts,
    alerts,
  );
  return { service, qb, sets, feedbacks, optOuts, alerts, users };
}

describe('CareWebhookService', () => {
  it('sai chữ ký: bỏ qua (REJECTED), không ghi DB', async () => {
    const { service, qb } = setup();
    const { raw } = signed({ event_name: 'user_received_message' });
    await expect(service.handle(raw, 'mac=deadbeef')).resolves.toBe('REJECTED');
    await expect(service.handle(raw, undefined)).resolves.toBe('REJECTED');
    await expect(service.handle('not json', undefined)).resolves.toBe(
      'REJECTED',
    );
    expect(qb.execute).not.toHaveBeenCalled();
  });

  it('body bị sửa sau khi ký: REJECTED', async () => {
    const { service } = setup();
    const { raw, header } = signed({ event_name: 'user_feedback' });
    await expect(
      service.handle(raw.replace('user_feedback', 'user_withdraw'), header),
    ).resolves.toBe('REJECTED');
  });

  it('app_id khác: REJECTED', async () => {
    const { service } = setup();
    const timestamp = '1';
    const raw = JSON.stringify({ app_id: 'other', timestamp });
    const header = `mac=${computeZaloSignature('app1', raw, timestamp, config.oaSecretKey)}`;
    await expect(service.handle(raw, header)).resolves.toBe('REJECTED');
  });

  it('user_received_message: đổi tin sang DELIVERED theo tracking_id', async () => {
    const { service, sets, qb } = setup();
    const { raw, header } = signed({
      event_name: 'user_received_message',
      message: { tracking_id: 'trk1', delivery_time: '1733540000000' },
    });
    await expect(service.handle(raw, header)).resolves.toBe('DELIVERED');
    expect(sets[0]).toMatchObject({ status: 'DELIVERED' });
    expect(qb.andWhere).toHaveBeenCalledWith('tracking_id = :trackingId', {
      trackingId: 'trk1',
    });
  });

  it('user_received_message lặp lại (không còn dòng khớp): NOT_MATCHED', async () => {
    const { service } = setup({ affected: 0 });
    const { raw, header } = signed({
      event_name: 'user_received_message',
      message: { msg_id: 'z1' },
    });
    await expect(service.handle(raw, header)).resolves.toBe('NOT_MATCHED');
  });

  it('user_feedback: chuyển sang ghi đánh giá', async () => {
    const { service, feedbacks } = setup();
    const { raw, header } = signed({
      event_name: 'user_feedback',
      message: { rate: 2, tracking_id: 'trk1' },
    });
    await expect(service.handle(raw, header)).resolves.toBe('FEEDBACK');
    expect(feedbacks.record).toHaveBeenCalled();
  });

  it('user_withdraw: bật cờ theo user_id; có SĐT thì chặn theo SĐT', async () => {
    const { service, optOuts } = setup({ sharedPhone: '84901234567' });
    const { raw, header } = signed({
      event_name: 'user_withdraw',
      user_id: 'zu1',
    });
    await expect(service.handle(raw, header)).resolves.toBe('WITHDRAW');
    expect(optOuts.flagZaloUser).toHaveBeenCalledWith({}, 'zu1');
    await expect(service.resolveWithdrawPhone('zu1')).resolves.toBe(
      '84901234567',
    );
    expect(optOuts.flagPhone).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        phone: '84901234567',
        source: 'ZALO_WITHDRAW',
      }),
    );
  });

  it('user_withdraw không tra được SĐT: báo quản lý', async () => {
    const { service, alerts } = setup({ sharedPhone: null });
    await expect(service.resolveWithdrawPhone('zu2')).resolves.toBeNull();
    expect(alerts.alert).toHaveBeenCalledWith(
      'WITHDRAW_NO_PHONE',
      expect.objectContaining({ extraUserIds: ['u9'] }),
    );
  });

  it('sự kiện khác: IGNORED', async () => {
    const { service } = setup();
    const { raw, header } = signed({ event_name: 'user_send_text' });
    await expect(service.handle(raw, header)).resolves.toBe('IGNORED');
  });

  it('ghi file JSON Lines khi có ZALO_WEBHOOK_LOG_FILE, không ghi user_id', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'care-hook-'));
    const file = join(dir, 'zalo.jsonl');
    process.env.ZALO_WEBHOOK_LOG_FILE = file;
    try {
      const { service } = setup();
      const { raw, header } = signed({
        event_name: 'follow',
        user_id: 'u-123',
      });
      await expect(service.handle(raw, header)).resolves.toBe('IGNORED');
      await service.handle(raw, 'mac=bad');
      const text = await readFile(file, 'utf8');
      const rows = text
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l));
      expect(rows).toMatchObject([
        { eventName: 'follow', result: 'IGNORED' },
        {
          eventName: 'follow',
          result: 'REJECTED',
          reason: 'sai chữ ký hoặc app_id',
        },
      ]);
      expect(text).not.toContain('u-123');
    } finally {
      delete process.env.ZALO_WEBHOOK_LOG_FILE;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
