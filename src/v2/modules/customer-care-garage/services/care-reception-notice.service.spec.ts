import type { DataSource } from 'typeorm';

import type { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import type { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';
import type { CareOptOutService } from './care-opt-out.service';
import { CareReceptionNoticeService } from './care-reception-notice.service';
import type {
  CareReceptionReaderService,
  CareReceptionRow,
} from './care-reception-reader.service';

/** Thứ Hai 07/12/2026 10:00 giờ VN. */
const NOW = new Date('2026-12-07T03:00:00Z');

const setting = {
  key: 'RECEPTION_RECEIVED',
  enabled: true,
  sendHourFrom: 8,
  sendHourTo: 21,
  skipSunday: true,
  templateId: '678505',
  templateParamMap: {
    ten_khach: 'customerName',
    ma_phieu: 'receptionNo',
    gio_nhan: 'receivedAt',
    co_van: 'advisorName',
  },
} as unknown as CustomerCareSettingGarage;

const row = (over: Partial<CareReceptionRow> = {}): CareReceptionRow => ({
  receptionId: 'r1',
  receptionNo: 'TN2612-0001',
  status: 'RECEIVED',
  isDeleted: false,
  licensePlate: '51A-12345',
  vehicleBrandName: 'Toyota',
  vehicleModelName: 'Vios',
  receivedAt: NOW,
  advisorName: 'Cố vấn A',
  branchName: null,
  customerId: 'gc1',
  customerName: 'Anh Nam',
  customerPhone: '84912345678',
  ...over,
});

function setup(opts: {
  setting?: Partial<CustomerCareSettingGarage> | null;
  row?: CareReceptionRow | null;
  optedOut?: boolean;
  inserted?: boolean;
  failInsert?: boolean;
}) {
  const values: Record<string, unknown>[] = [];
  const insertQb: Record<string, jest.Mock> = {};
  for (const k of ['insert', 'orIgnore', 'returning']) {
    insertQb[k] = jest.fn().mockReturnValue(insertQb);
  }
  insertQb.values = jest.fn((v: Record<string, unknown>) => {
    values.push(v);
    return insertQb;
  });
  insertQb.execute = opts.failInsert
    ? jest.fn().mockRejectedValue(new Error('db down'))
    : jest.fn().mockResolvedValue({
        raw: opts.inserted === false ? [] : [{ id: 'm1' }],
      });
  const settingValue =
    opts.setting === null ? null : { ...setting, ...(opts.setting ?? {}) };
  const manager = {
    getRepository: jest.fn(() => ({
      findOne: jest.fn().mockResolvedValue(settingValue),
      createQueryBuilder: () => insertQb,
    })),
  };
  const dataSource = {
    manager,
    transaction: jest.fn(async (cb) => cb(manager)),
  } as unknown as DataSource;
  const reader = {
    findReception: jest
      .fn()
      .mockResolvedValue(opts.row === undefined ? row() : opts.row),
  } as unknown as CareReceptionReaderService;
  const optOuts = {
    isOptedOut: jest.fn().mockResolvedValue(opts.optedOut ?? false),
  } as unknown as CareOptOutService;
  const service = new CareReceptionNoticeService(dataSource, reader, optOuts);
  return { service, values, insertQb };
}

describe('CareReceptionNoticeService.enqueueOnReceive', () => {
  it('trong khung giờ: xếp tin PENDING gửi ngay, khóa trùng theo phiếu, template của cài đặt', async () => {
    const { service, values, insertQb } = setup({});
    expect(await service.enqueueOnReceive('r1', NOW)).toBe('PENDING');
    expect(values[0]).toMatchObject({
      campaign: 'RECEPTION_RECEIVED',
      receptionId: 'r1',
      customerId: 'gc1',
      phone: '84912345678',
      dedupeKey: 'RECEPTION:r1',
      anchorSource: 'RECEPTION_RECEIVED',
      scheduledAt: NOW,
      status: 'PENDING',
      templateId: '678505',
    });
    expect(insertQb.orIgnore).toHaveBeenCalled();
  });

  it('ngoài khung giờ (22h): dời sang 08:00 sáng hôm sau', async () => {
    const late = new Date('2026-12-07T15:00:00Z');
    const { service, values } = setup({});
    await service.enqueueOnReceive('r1', late);
    expect(values[0].scheduledAt).toEqual(new Date('2026-12-08T01:00:00Z'));
  });

  it('chiến dịch tắt: không xếp tin', async () => {
    const { service, values } = setup({ setting: { enabled: false } });
    expect(await service.enqueueOnReceive('r1', NOW)).toBeNull();
    expect(values).toHaveLength(0);
  });

  it('phiếu chưa gắn khách / có cờ không nhận tin: ghi tin bỏ qua để báo cáo', async () => {
    const noCustomer = setup({ row: row({ customerId: null }) });
    expect(await noCustomer.service.enqueueOnReceive('r1', NOW)).toBe(
      'SKIPPED_NO_CUSTOMER',
    );
    const optedOut = setup({ optedOut: true });
    expect(await optedOut.service.enqueueOnReceive('r1', NOW)).toBe(
      'SKIPPED_OPT_OUT',
    );
  });

  it('tin đã có (nhận lại): không báo xếp mới; lỗi DB chỉ ghi log, không ném lỗi', async () => {
    expect(
      await setup({ inserted: false }).service.enqueueOnReceive('r1', NOW),
    ).toBeNull();
    expect(
      await setup({ failInsert: true }).service.enqueueOnReceive('r1', NOW),
    ).toBeNull();
  });
});

describe('CareReceptionNoticeService.recheck', () => {
  const msg = {
    id: 'm1',
    receptionId: 'r1',
  } as unknown as CustomerCareMessageGarage;

  it('đủ điều kiện: trả SĐT và tham số template từ phiếu tiếp nhận', async () => {
    const { service } = setup({});
    expect(await service.recheck(msg, setting)).toEqual({
      ok: true,
      phone: '84912345678',
      templateData: {
        ten_khach: 'Anh Nam',
        ma_phieu: 'TN2612-0001',
        gio_nhan: '10:00 07/12/2026',
        co_van: 'Cố vấn A',
      },
    });
  });

  it('phiếu đã hủy hoặc đã xóa: CANCELLED_STALE', async () => {
    const cancelled = setup({ row: row({ status: 'CANCELLED' }) });
    expect(await cancelled.service.recheck(msg, setting)).toMatchObject({
      ok: false,
      status: 'CANCELLED_STALE',
    });
    const deleted = setup({ row: row({ isDeleted: true }) });
    expect(await deleted.service.recheck(msg, setting)).toMatchObject({
      ok: false,
      status: 'CANCELLED_STALE',
    });
  });

  it('khách bật cờ không nhận tin sau khi xếp: SKIPPED_OPT_OUT', async () => {
    const { service } = setup({ optedOut: true });
    expect(await service.recheck(msg, setting)).toMatchObject({
      ok: false,
      status: 'SKIPPED_OPT_OUT',
    });
  });
});
