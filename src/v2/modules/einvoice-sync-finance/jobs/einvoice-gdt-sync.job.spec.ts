import { GdtCronStateHelper } from '@/v2/core/engines/einvoice-gdt';

import {
  EinvoiceGdtSyncJob,
  resolveLookbackDays,
} from './einvoice-gdt-sync.job';

function setup() {
  const sync = {
    syncRange: jest.fn(async ({ direction }) => ({
      direction,
      imported: 1,
      totalItemsFetched: 2,
    })),
  };
  const sessions = { ensureSession: jest.fn(async () => ({ token: 't' })) };
  const notifier = {
    passwordError: jest.fn(),
    tokenExpired: jest.fn(),
    incomplete: jest.fn(),
    success: jest.fn(),
  };
  const job = new EinvoiceGdtSyncJob(
    sync as any,
    sessions as any,
    notifier as any,
  );
  job.betweenDirectionsMs = 0;
  return { job, sync, sessions, notifier };
}

describe('EinvoiceGdtSyncJob', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = { ...env, ENABLE_CRON: 'true', ENABLE_INVOICE_CRON: 'true' };
    GdtCronStateHelper.resetStateForTest();
  });
  afterAll(() => {
    process.env = env;
  });

  it('lịch phút 15 các giờ 09–21, giờ VN', () => {
    const { job } = setup();
    expect(job.cron).toBe('0 15 9-21 * * *');
    expect(job.timeZone).toBe('Asia/Ho_Chi_Minh');
  });

  it('lookback mặc định 35, giá trị sai dùng mặc định', () => {
    expect(resolveLookbackDays(undefined)).toBe(35);
    expect(resolveLookbackDays('7')).toBe(7);
    expect(resolveLookbackDays('abc')).toBe(35);
    expect(resolveLookbackDays('0')).toBe(35);
  });

  it('chạy IN rồi OUT trong khoảng lùi, báo thành công', async () => {
    const { job, sync, notifier } = setup();
    process.env.GDT_CRON_LOOKBACK_DAYS = '10';
    await job.run(new Date('2026-12-17T03:00:00Z'));
    expect(sync.syncRange.mock.calls.map((c) => c[0])).toEqual([
      {
        direction: 'IN',
        dateFrom: '2026-12-07',
        dateTo: '2026-12-17',
        waitForCompletion: true,
      },
      {
        direction: 'OUT',
        dateFrom: '2026-12-07',
        dateTo: '2026-12-17',
        waitForCompletion: true,
      },
    ]);
    expect(notifier.incomplete).toHaveBeenCalledWith([]);
    expect(notifier.success).toHaveBeenCalled();
  });

  it('IN lỗi thường vẫn chạy OUT, báo thiếu', async () => {
    const { job, sync, notifier } = setup();
    sync.syncRange.mockRejectedValueOnce(new Error('timeout'));
    await job.run();
    expect(sync.syncRange).toHaveBeenCalledTimes(2);
    expect(notifier.incomplete).toHaveBeenCalledWith(['lỗi: timeout']);
  });

  it('lỗi xác thực: tạm dừng cron và báo sai mật khẩu', async () => {
    const { job, sync, notifier } = setup();
    sync.syncRange.mockRejectedValueOnce(
      Object.assign(new Error('Unauthorized'), { status: 401 }),
    );
    await job.run();
    expect(GdtCronStateHelper.isPaused()).toBe(true);
    expect(notifier.passwordError).toHaveBeenCalled();
    expect(sync.syncRange).toHaveBeenCalledTimes(1);
  });

  it('không có phiên dùng được: báo token hết hạn, không đồng bộ', async () => {
    const { job, sync, sessions, notifier } = setup();
    sessions.ensureSession.mockRejectedValueOnce(
      new Error('GDT_TOKEN_EXPIRED'),
    );
    await job.run();
    expect(notifier.tokenExpired).toHaveBeenCalled();
    expect(sync.syncRange).not.toHaveBeenCalled();
  });

  it('đang tạm dừng hoặc tắt ENABLE_INVOICE_CRON: bỏ qua', async () => {
    const { job, sync } = setup();
    GdtCronStateHelper.pauseDueToAuthError();
    await job.run();
    GdtCronStateHelper.resume();
    process.env.ENABLE_INVOICE_CRON = 'false';
    await job.run();
    expect(sync.syncRange).not.toHaveBeenCalled();
  });
});
