import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';

import type { ZaloTokenService } from '@/v2/modules/zalo-oa';
import type { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import { CareSettingsService } from './care-settings.service';

function makeSetting(
  over: Partial<CustomerCareSettingGarage> = {},
): CustomerCareSettingGarage {
  return {
    id: 's1',
    key: 'THANKS_AFTER_SERVICE',
    enabled: false,
    delayDays: 3,
    daysBefore: null,
    sendHourFrom: 8,
    sendHourTo: 21,
    skipSunday: true,
    templateId: '678505',
    templateParamMap: { customer_name: 'customerName' },
    activeFrom: null,
    dedupeDays: 7,
    maxPerPhone30d: 2,
    lowRatingThreshold: 3,
    lowRatingNotifyUserIds: [],
    voucherConfig: null,
    updatedBy: null,
    ...over,
  } as unknown as CustomerCareSettingGarage;
}

function setup(row: CustomerCareSettingGarage | null, status = 'OK') {
  const execute = jest.fn().mockResolvedValue({ affected: 4 });
  const qb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute,
  };
  const txRepo = {
    findOne: jest.fn().mockResolvedValue(row),
    save: jest.fn(async (r: CustomerCareSettingGarage) => r),
  };
  const manager = {
    getRepository: () => txRepo,
    createQueryBuilder: () => qb,
  };
  const repo = {
    manager: { transaction: jest.fn(async (cb) => cb(manager)) },
  } as unknown as Repository<CustomerCareSettingGarage>;
  const tokens = { status } as unknown as ZaloTokenService;
  return { service: new CareSettingsService(repo, tokens), txRepo, qb };
}

describe('CareSettingsService.update', () => {
  const now = new Date('2026-12-07T03:00:00Z');

  it('bật chiến dịch: active_from = thời điểm bật, khóa dòng pessimistic_write', async () => {
    const { service, txRepo } = setup(makeSetting());
    const { before, after } = await service.update(
      'THANKS_AFTER_SERVICE',
      { enabled: true },
      'u1',
      now,
    );
    expect(before.enabled).toBe(false);
    expect(after.enabled).toBe(true);
    expect(after.activeFrom).toEqual(now);
    expect(after.updatedBy).toBe('u1');
    expect(txRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
  });

  it('không cho bật khi kết nối Zalo lỗi', async () => {
    const { service } = setup(makeSetting(), 'TOKEN_INVALID');
    await expect(
      service.update('THANKS_AFTER_SERVICE', { enabled: true }, 'u1', now),
    ).rejects.toThrow(BadRequestException);
  });

  it('không cho bật khi thiếu template hoặc chưa ánh xạ tham số', async () => {
    const noTemplate = setup(makeSetting({ templateId: null }));
    await expect(
      noTemplate.service.update(
        'THANKS_AFTER_SERVICE',
        { enabled: true },
        'u1',
      ),
    ).rejects.toThrow('Chưa có template ZBS');
    const noMap = setup(makeSetting({ templateParamMap: {} }));
    await expect(
      noMap.service.update('THANKS_AFTER_SERVICE', { enabled: true }, 'u1'),
    ).rejects.toThrow('Chưa ánh xạ tham số');
  });

  it('chưa cho bật chiến dịch sinh nhật (giai đoạn 2)', async () => {
    const { service } = setup(
      makeSetting({ key: 'BIRTHDAY', delayDays: null, daysBefore: 0 }),
    );
    await expect(
      service.update('BIRTHDAY', { enabled: true }, 'u1', now),
    ).rejects.toThrow('giai đoạn 2');
  });

  it('bật được chiến dịch xác nhận nhận xe, không cần số ngày gửi sau', async () => {
    const { service } = setup(
      makeSetting({
        key: 'RECEPTION_RECEIVED',
        delayDays: null,
        templateParamMap: { ma_phieu: 'receptionNo', gio_nhan: 'receivedAt' },
      }),
    );
    const { after } = await service.update(
      'RECEPTION_RECEIVED',
      { enabled: true },
      'u1',
      now,
    );
    expect(after).toMatchObject({ enabled: true, activeFrom: now });
  });

  it('tắt chiến dịch hủy tin PENDING (CANCELLED_DISABLED)', async () => {
    const { service, qb } = setup(makeSetting({ enabled: true }));
    const { cancelledPending } = await service.update(
      'THANKS_AFTER_SERVICE',
      { enabled: false },
      'u1',
      now,
    );
    expect(cancelledPending).toBe(4);
    expect(qb.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'CANCELLED_DISABLED' }),
    );
  });

  it('giờ bắt đầu phải nhỏ hơn giờ kết thúc', async () => {
    const { service } = setup(makeSetting());
    await expect(
      service.update('THANKS_AFTER_SERVICE', { sendHourFrom: 21 }, 'u1'),
    ).rejects.toThrow('Giờ bắt đầu');
  });

  it('active_from không được lùi quá N + 2 ngày', async () => {
    const { service } = setup(makeSetting({ enabled: true }));
    await expect(
      service.update(
        'THANKS_AFTER_SERVICE',
        { activeFrom: '2026-11-01T00:00:00Z' },
        'u1',
        now,
      ),
    ).rejects.toThrow('N + 2');
  });

  it('chiến dịch không tồn tại trả 404', async () => {
    const { service } = setup(makeSetting());
    await expect(
      service.update('XYZ', { enabled: true }, 'u1'),
    ).rejects.toThrow(NotFoundException);
  });
});
