import { Subject } from 'rxjs';

import { InvoicePortalService } from './invoice-portal.service';

function setup() {
  const progress$ = new Subject<any>();
  const sessions = {
    getPublicConfig: jest.fn(async () => ({ hasToken: true })),
    getCredentials: jest.fn(),
    saveCredentials: jest.fn(),
    autoRelogin: jest.fn(),
    getCaptcha: jest.fn(),
    loginWithCaptcha: jest.fn(),
    isTokenValid: jest.fn(async () => true),
  };
  const sync = {
    progress$,
    syncRange: jest.fn(async () => ({ imported: 1 })),
    bulkDownloadXml: jest.fn(async () => ({ count: 2 })),
    syncDetail: jest.fn(),
  };
  const lifecycle = {
    findOne: jest.fn(async (id: string) => ({ data: { id } })),
  };
  const service = new InvoicePortalService(
    sessions as any,
    sync as any,
    lifecycle as any,
  );
  return { service, sessions, sync, lifecycle, progress$ };
}

describe('InvoicePortalService (V1 ủy quyền sang V2)', () => {
  it('SSE dùng kênh tiến trình của V2', () => {
    const { service, progress$ } = setup();
    expect(service.progress$).toBe(progress$);
  });

  it('purchase → IN, sold → OUT, giữ token/người bấm/chờ', async () => {
    const { service, sync } = setup();
    await service.syncFromPortal(
      { dateFrom: '2026-12-01', dateTo: '2026-12-10', token: 't' } as any,
      'u1',
      true,
    );
    await service.syncFromPortal({
      type: 'sold',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-10',
    } as any);
    expect(sync.syncRange.mock.calls.map((c: any[]) => c[0])).toEqual([
      {
        direction: 'IN',
        dateFrom: '2026-12-01',
        dateTo: '2026-12-10',
        token: 't',
        cookies: undefined,
        actorId: 'u1',
        waitForCompletion: true,
      },
      {
        direction: 'OUT',
        dateFrom: '2026-12-01',
        dateTo: '2026-12-10',
        token: undefined,
        cookies: undefined,
        actorId: undefined,
        waitForCompletion: false,
      },
    ]);
  });

  it('đồng bộ chi tiết qua V2 rồi trả bản V1 đã mirror', async () => {
    const { service, sync, lifecycle } = setup();
    expect(await service.syncDetailFromPortal('inv', 't')).toEqual({
      id: 'inv',
    });
    expect(sync.syncDetail).toHaveBeenCalledWith('inv', 't', undefined);
    expect(lifecycle.findOne).toHaveBeenCalledWith('inv');
  });

  it('tải lại hàng loạt và cấu hình đi qua V2', async () => {
    const { service, sync, sessions } = setup();
    await service.bulkDownloadXml(undefined, undefined, 'OUT', 'run-1');
    expect(sync.bulkDownloadXml).toHaveBeenCalledWith(
      undefined,
      undefined,
      'OUT',
      'run-1',
    );
    await service.getPortalConfig();
    expect(sessions.getPublicConfig).toHaveBeenCalled();
    await service.savePortalConfig('t', 'c', 'u', 'p');
    expect(sessions.saveCredentials).toHaveBeenCalledWith('t', 'c', 'u', 'p');
  });

  it('token rỗng thì không gọi Cổng', async () => {
    const { service, sessions } = setup();
    expect(await service.checkTokenValid('')).toBe(false);
    expect(sessions.isTokenValid).not.toHaveBeenCalled();
  });
});
