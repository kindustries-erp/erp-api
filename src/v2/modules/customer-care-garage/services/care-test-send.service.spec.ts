import { BadRequestException, HttpException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import type { ZaloZbsClient } from '@/v2/modules/zalo-oa';
import type { CareSettingsService } from './care-settings.service';
import {
  CARE_TEST_SEND_LIMIT,
  CareTestSendService,
} from './care-test-send.service';

const NOW = new Date('2026-12-07T03:00:00Z');
const ALLOWED = '84901234567';

function setup(
  opts: {
    templateId?: string | null;
    sendResult?: Record<string, unknown>;
  } = {},
) {
  const repo = {
    create: jest.fn((v: Record<string, unknown>) => v),
    save: jest.fn(async (v: Record<string, unknown>) => ({ id: 'm1', ...v })),
    update: jest.fn(),
  };
  const dataSource = {
    getRepository: () => repo,
  } as unknown as DataSource;
  const settings = {
    get: jest.fn().mockResolvedValue({
      key: 'THANKS_AFTER_SERVICE',
      templateId: opts.templateId === undefined ? '678505' : opts.templateId,
      templateParamMap: { customer_name: 'customerName' },
      sendHourFrom: 8,
      sendHourTo: 20,
      skipSunday: false,
    }),
  } as unknown as CareSettingsService;
  const zbs = {
    isPhoneAllowedInDev: jest.fn((p: string) => p === ALLOWED),
    sendTemplate: jest.fn().mockResolvedValue(
      opts.sendResult ?? {
        outcome: 'SENT',
        msgId: 'zmsg1',
        sentAt: NOW,
      },
    ),
  } as unknown as ZaloZbsClient;
  return {
    service: new CareTestSendService(dataSource, settings, zbs),
    repo,
    zbs,
  };
}

describe('CareTestSendService.testSend', () => {
  it('gửi tới SĐT được phép: ghi tin TEST, dữ liệu mẫu, lưu msg_id', async () => {
    const { service, repo, zbs } = setup();
    const result = await service.testSend(
      'THANKS_AFTER_SERVICE',
      { phone: '0901234567' },
      'u1',
      NOW,
    );
    expect(result).toMatchObject({ messageId: 'm1', status: 'SENT' });
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        campaign: 'TEST',
        phone: ALLOWED,
        templateId: '678505',
        templateData: { customer_name: 'Khách thử nghiệm' },
      }),
    );
    expect(zbs.sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ phone: ALLOWED, templateId: '678505' }),
    );
    expect(repo.update).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({ status: 'SENT', zaloMsgId: 'zmsg1' }),
    );
  });

  it('SĐT ngoài ZALO_DEV_ALLOWED_PHONES hoặc sai định dạng: 400, không gọi Zalo', async () => {
    const { service, zbs } = setup();
    await expect(
      service.testSend(
        'THANKS_AFTER_SERVICE',
        { phone: '0912345678' },
        'u1',
        NOW,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.testSend('THANKS_AFTER_SERVICE', { phone: 'abc' }, 'u1', NOW),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(zbs.sendTemplate).not.toHaveBeenCalled();
  });

  it('chiến dịch chưa có template: 400', async () => {
    const { service } = setup({ templateId: null });
    await expect(
      service.testSend(
        'THANKS_AFTER_SERVICE',
        { phone: '0901234567' },
        'u1',
        NOW,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it(`quá ${CARE_TEST_SEND_LIMIT} lần mỗi giờ cho một người: 429, người khác vẫn gửi được`, async () => {
    const { service } = setup();
    const send = (actor: string) =>
      service.testSend(
        'THANKS_AFTER_SERVICE',
        { phone: '0901234567' },
        actor,
        NOW,
      );
    for (let i = 0; i < CARE_TEST_SEND_LIMIT; i++) await send('u1');
    const err = await send('u1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(429);
    await expect(send('u2')).resolves.toMatchObject({ status: 'SENT' });
  });

  it('lỗi mạng (lẽ ra hẹn gửi lại): tin thử ghi FAILED, không hẹn lại', async () => {
    const { service, repo } = setup({
      sendResult: {
        outcome: 'NOT_SENT',
        reason: 'NETWORK',
        message: 'timeout',
      },
    });
    const result = await service.testSend(
      'THANKS_AFTER_SERVICE',
      { phone: '0901234567' },
      'u1',
      NOW,
    );
    expect(result.status).toBe('FAILED');
    expect(repo.update).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({
        status: 'FAILED',
        zaloMsgId: null,
        sentAt: null,
      }),
    );
  });
});
