import type { DataSource } from 'typeorm';

import { CustomerCareFeedbackGarage } from '../entities/customer-care-feedback-garage.entity';
import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import type { CareAlertService } from './care-alert.service';
import { CareFeedbackService } from './care-feedback.service';

const message = {
  id: 'm1',
  caseId: 'c1',
  customerId: 'gc1',
  phone: '84901234567',
  trackingId: 'trk1',
};

function setup(opts: {
  found?: boolean;
  inserted?: boolean;
  notifyUserIds?: string[];
}) {
  let values: Record<string, unknown> = {};
  const insertQb = {
    insert: jest.fn().mockReturnThis(),
    into: jest.fn().mockReturnThis(),
    values: jest.fn((v: Record<string, unknown>) => {
      values = v;
      return insertQb;
    }),
    orIgnore: jest.fn().mockReturnThis(),
    returning: jest.fn().mockReturnThis(),
    execute: jest.fn(async () => ({
      raw: opts.inserted === false ? [] : [{ id: 'f1' }],
    })),
  };
  const repos = new Map<unknown, unknown>([
    [
      CustomerCareMessageGarage,
      {
        findOne: jest
          .fn()
          .mockResolvedValue(opts.found === false ? null : message),
      },
    ],
    [
      CustomerCareSettingGarage,
      {
        findOne: jest.fn().mockResolvedValue({
          lowRatingThreshold: 3,
          lowRatingNotifyUserIds: opts.notifyUserIds ?? [],
        }),
      },
    ],
    [
      CustomerCareFeedbackGarage,
      {
        findOneOrFail: jest.fn(async () => ({ id: 'f1', ...values })),
      },
    ],
  ]);
  const dataSource = {
    getRepository: (entity: unknown) => repos.get(entity),
    createQueryBuilder: () => insertQb,
    query: jest
      .fn()
      .mockResolvedValue([
        { customer_name: 'Anh Nam', license_plate: '51A', case_code: 'RO-1' },
      ]),
  } as unknown as DataSource;
  const alerts = {
    notifyUsers: jest.fn(),
    notifyAdmins: jest.fn(),
  } as unknown as CareAlertService;
  return {
    service: new CareFeedbackService(dataSource, alerts),
    alerts,
    insertQb,
    getValues: () => values,
  };
}

describe('CareFeedbackService.record', () => {
  it('đánh giá thấp: NEW, báo người nhận trong cài đặt', async () => {
    const { service, alerts, getValues } = setup({ notifyUserIds: ['u1'] });
    const fb = await service.record({
      message: { rate: 2, tracking_id: 'trk1', note: ' chờ lâu ' },
    });
    expect(fb).not.toBeNull();
    expect(getValues()).toMatchObject({
      messageId: 'm1',
      rating: 2,
      comment: 'chờ lâu',
      handlingStatus: 'NEW',
    });
    expect(alerts.notifyUsers).toHaveBeenCalledWith(
      ['u1'],
      expect.objectContaining({ type: 'WARNING' }),
    );
  });

  it('đánh giá tốt không lời bình: RESOLVED, không báo', async () => {
    const { service, alerts, getValues } = setup({});
    await service.record({ message: { rate: 5, tracking_id: 'trk1' } });
    expect(getValues()).toMatchObject({ handlingStatus: 'RESOLVED' });
    expect(alerts.notifyUsers).not.toHaveBeenCalled();
    expect(alerts.notifyAdmins).not.toHaveBeenCalled();
  });

  it('đánh giá tốt có lời bình: báo admin khi chưa cấu hình người nhận', async () => {
    const { service, alerts } = setup({});
    await service.record({
      message: { rate: 5, tracking_id: 'trk1', feedbacks: ['Nhân viên tốt'] },
    });
    expect(alerts.notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'INFO' }),
    );
  });

  it('ghi idempotent: đánh giá đã có thì trả null, không báo lại', async () => {
    const { service, alerts, insertQb } = setup({ inserted: false });
    await expect(
      service.record({ message: { rate: 1, tracking_id: 'trk1' } }),
    ).resolves.toBeNull();
    expect(insertQb.orIgnore).toHaveBeenCalled();
    expect(alerts.notifyAdmins).not.toHaveBeenCalled();
  });

  it('không ghép được tin hoặc số sao sai: bỏ qua', async () => {
    const notFound = setup({ found: false });
    await expect(
      notFound.service.record({ message: { rate: 3, msg_id: 'z' } }),
    ).resolves.toBeNull();
    const bad = setup({});
    await expect(
      bad.service.record({ message: { rate: 9, tracking_id: 'trk1' } }),
    ).resolves.toBeNull();
  });
});
