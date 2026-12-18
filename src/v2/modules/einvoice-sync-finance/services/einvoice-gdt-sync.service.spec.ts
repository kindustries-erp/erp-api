import { GdtTokenExpiredError } from '@/v2/core/engines/einvoice-gdt';

import { InvoiceSyncHookRegistry } from '../invoice-sync-hook.registry';
import { EinvoiceGdtSyncService } from './einvoice-gdt-sync.service';
import {
  EinvoiceSyncProgress,
  type EinvoiceSyncProgressEvent,
} from './einvoice-sync-progress.service';

const flush = () => new Promise((r) => setImmediate(r));
/** Chờ tác vụ nền kết thúc (khóa được nhả). */
const untilReleased = async (release: jest.Mock) => {
  for (let i = 0; i < 200 && release.mock.calls.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
};
const rawItem = (shdon: number) => ({
  __taxInvoiceType: 'STANDARD',
  shdon,
  khhdon: 'C26',
  nbten: 'A',
});

function setup() {
  const session = { token: 't' };
  const client = {
    listInvoices: jest.fn(async () => ({
      rawItems: [rawItem(1), rawItem(2), rawItem(3)],
      totalFromPortal: 3,
      pagesFetched: 1,
      succeededRequests: 1,
      failedSegments: [],
      truncatedWindows: 0,
      session,
    })),
  };
  const sessions = {
    client,
    ensureSession: jest.fn(async () => session),
    relogin: jest.fn(async () => ({ token: 't2' })),
  };
  const store = {
    upsertListItem: jest.fn(async (raw: any) => {
      if (raw.shdon === 3) throw new Error('db down');
      return {
        id: `id${raw.shdon}`,
        created: raw.shdon === 1,
        needsDetail: raw.shdon === 1,
      };
    }),
    findById: jest.fn(async (id: string) => ({
      id,
      invoiceNo: id,
      direction: 'IN',
    })),
    findIncomplete: jest.fn(async () => [{ id: 'x1' }, { id: 'x2' }]),
  };
  const details = { syncOne: jest.fn(async (..._args: any[]) => undefined) };
  const branches = { preload: jest.fn() };
  const release = jest.fn();
  const lock = { acquire: jest.fn(async () => release) };
  const hooks = new InvoiceSyncHookRegistry();
  const hook = jest.fn();
  hooks.register('test', hook);
  const notifications = { createForUser: jest.fn() };
  const progress = new EinvoiceSyncProgress();
  const events: EinvoiceSyncProgressEvent[] = [];
  progress.progress$.subscribe((e) => events.push(e));
  const service = new EinvoiceGdtSyncService(
    sessions as any,
    store as any,
    details as any,
    branches as any,
    lock as any,
    progress,
    hooks,
    notifications as any,
  );
  service.detailDelayMs = () => 0;
  return {
    service,
    sessions,
    client,
    store,
    details,
    lock,
    release,
    hook,
    notifications,
    events,
  };
}

describe('EinvoiceGdtSyncService', () => {
  it('kiểm ngày trước khi lấy phiên', async () => {
    const { service, sessions } = setup();
    await expect(
      service.syncRange({
        direction: 'IN',
        dateFrom: '2026-12-10',
        dateTo: '2026-12-01',
      }),
    ).rejects.toThrow('dateFrom');
    expect(sessions.ensureSession).not.toHaveBeenCalled();
  });

  it('syncRange chờ xong: đếm thêm/có sẵn/lỗi, tải chi tiết nền, chạy hook rồi nhả khóa', async () => {
    const { service, details, release, hook, lock } = setup();
    const res = await service.syncRange({
      direction: 'IN',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-10',
      waitForCompletion: true,
    });
    expect(lock.acquire).toHaveBeenCalledWith('IN', res.runId);
    expect(res).toMatchObject({
      totalItemsFetched: 3,
      imported: 1,
      skipped: 1,
      errors: ['db down'],
      xmlDownloadQueued: 1,
    });
    await untilReleased(release);
    // Khóa nhả trước khi chạy hook: chờ hook chạy xong ở vòng sự kiện kế tiếp.
    await new Promise((r) => setTimeout(r, 0));
    expect(details.syncOne).toHaveBeenCalledTimes(1);
    expect(details.syncOne.mock.calls[0][2]).toMatchObject({ xml: 'always' });
    expect(hook).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger: 'range',
        direction: 'IN',
        invoiceIds: ['id1'],
        dateFrom: '2026-12-01',
        dateTo: '2026-12-10',
      }),
    );
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('mọi sự kiện của lượt mang cùng runId; mỗi hóa đơn có dòng kết quả, kết thúc bằng done', async () => {
    const { service, release, events } = setup();
    const res = await service.syncRange({
      direction: 'IN',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-10',
      waitForCompletion: true,
    });
    await untilReleased(release);
    for (let i = 0; i < 200 && !events.some((e) => e.completed); i++)
      await new Promise((r) => setTimeout(r, 5));
    expect(res.runId).toEqual(expect.any(String));
    expect(events.every((e) => e.runId === res.runId)).toBe(true);
    expect(events.every((e) => e.direction === 'IN')).toBe(true);
    const store = events.filter((e) => e.stage === 'store' && e.invoiceId);
    expect(store.map((e) => [e.invoiceId, e.level])).toEqual([
      ['id1', 'success'],
      ['id2', 'info'],
    ]);
    expect(events.some((e) => e.stage === 'store' && e.level === 'error')).toBe(
      true,
    );
    expect(
      events.some((e) => e.stage === 'detail' && e.level === 'success'),
    ).toBe(true);
    const last = events[events.length - 1];
    expect(last).toMatchObject({
      stage: 'done',
      completed: true,
      level: 'success',
    });
  });

  it('có hóa đơn lỗi chi tiết: dòng kết thúc là cảnh báo, nêu số hóa đơn lỗi', async () => {
    const { service, details, events, hook } = setup();
    details.syncOne.mockRejectedValueOnce(new Error('value too long'));
    await service.bulkDownloadXml('t', undefined, 'IN');
    for (let i = 0; i < 200 && !events.some((e) => e.completed); i++)
      await new Promise((r) => setTimeout(r, 5));
    expect(events[events.length - 1]).toMatchObject({
      stage: 'done',
      completed: true,
      level: 'warn',
      message: 'Hoàn tất lượt đồng bộ IN, 1/2 hóa đơn lỗi chi tiết.',
    });
    expect(hook).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'bulk', invoiceIds: ['x2'] }),
    );
  });

  it('không chờ: trả runId ngay để client lọc SSE', async () => {
    const { service, release } = setup();
    const res = await service.syncRange({
      direction: 'OUT',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-01',
    });
    expect(res.runId).toEqual(expect.any(String));
    await untilReleased(release);
  });

  it('client gửi runId: mọi sự kiện dùng đúng runId đó', async () => {
    const { service, release, events } = setup();
    const runId = '7f1c2b4e-0000-4000-8000-000000000001';
    const res = await service.syncRange({
      direction: 'OUT',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-01',
      runId,
    });
    expect(res.runId).toBe(runId);
    await untilReleased(release);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.runId === runId)).toBe(true);
  });

  it('Cổng lỗi toàn bộ: ném lỗi, báo người bấm, nhả khóa', async () => {
    const { service, client, release, notifications, events } = setup();
    client.listInvoices.mockResolvedValueOnce({
      rawItems: [],
      totalFromPortal: 0,
      pagesFetched: 0,
      succeededRequests: 0,
      failedSegments: ['query 01/12-10/12: HTTP 500'],
      truncatedWindows: 0,
      session: { token: 't' },
    } as any);
    await expect(
      service.syncRange({
        direction: 'OUT',
        dateFrom: '2026-12-01',
        dateTo: '2026-12-10',
        actorId: 'u1',
        waitForCompletion: true,
      }),
    ).rejects.toThrow('Cổng thuế liên tục báo lỗi');
    expect(events[events.length - 1]).toMatchObject({
      stage: 'done',
      level: 'error',
      completed: true,
    });
    expect(notifications.createForUser).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ type: 'ERROR' }),
    );
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('không chờ: trả ngay ghi chú chạy ngầm', async () => {
    const { service, release } = setup();
    const res = await service.syncRange({
      direction: 'IN',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-10',
    });
    expect(res.note).toContain('chạy ngầm');
    await untilReleased(release);
  });

  it('token hết hạn khi tải chi tiết: đăng nhập lại một lần rồi làm tiếp', async () => {
    const { service, details, sessions, release, events } = setup();
    details.syncOne.mockRejectedValueOnce(new GdtTokenExpiredError());
    const res = await service.bulkDownloadXml(undefined, undefined, 'IN');
    expect(res.runId).toEqual(expect.any(String));
    await untilReleased(release);
    expect(sessions.relogin).toHaveBeenCalledTimes(1);
    expect(details.syncOne).toHaveBeenCalledTimes(3);
    expect(details.syncOne.mock.calls[1][1]).toEqual({ token: 't2' });
    expect(
      events.some((e) => e.stage === 'session' && e.level === 'warn'),
    ).toBe(true);
  });

  it('syncDetail: không có phiên thì trả hóa đơn hiện tại, không gọi Cổng', async () => {
    const { service, sessions, details } = setup();
    sessions.ensureSession.mockRejectedValueOnce(
      new Error('token is required'),
    );
    const res = await service.syncDetail('id9');
    expect(res).toMatchObject({ id: 'id9' });
    expect(details.syncOne).not.toHaveBeenCalled();
  });

  it('syncDetail: tải khi cần XML, chạy hook với đúng hóa đơn', async () => {
    const { service, details, hook } = setup();
    await service.syncDetail('id9');
    expect(details.syncOne.mock.calls[0][2]).toEqual({ xml: 'when-needed' });
    expect(hook).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'detail', invoiceIds: ['id9'] }),
    );
  });

  it('bulkDownloadXml: không có hóa đơn thiếu thì không lấy khóa', async () => {
    const { service, store, lock } = setup();
    store.findIncomplete.mockResolvedValueOnce([]);
    expect((await service.bulkDownloadXml('t', undefined, 'OUT')).count).toBe(
      0,
    );
    expect(lock.acquire).not.toHaveBeenCalled();
  });
});
