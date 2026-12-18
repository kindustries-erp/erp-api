import { BadRequestException, ConflictException } from '@nestjs/common';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { INVOICE_SYNC_RUNNING } from '../services/einvoice-sync-lock.service';
import { EinvoiceSyncPortalController } from './einvoice-sync-portal.controller';

const setup = () => {
  const sessions = {
    getPublicConfig: jest.fn().mockResolvedValue({ hasToken: true }),
    saveCredentials: jest.fn().mockResolvedValue(undefined),
    getCaptcha: jest
      .fn()
      .mockResolvedValue({ content: '<svg/>', key: 'k', text: 'secret' }),
    loginWithCaptcha: jest
      .fn()
      .mockResolvedValue({ success: true, token: 'secret', message: 'ok' }),
  };
  const sync = {
    syncRange: jest.fn().mockResolvedValue({ runId: 'r1' }),
    bulkDownloadXml: jest.fn().mockResolvedValue({ count: 2, runId: 'r2' }),
  };
  const notifier = { manualSyncFailed: jest.fn().mockResolvedValue(false) };
  const runs = { findRunningId: jest.fn().mockResolvedValue('running-1') };
  const ctrl = new EinvoiceSyncPortalController(
    sessions as never,
    sync as never,
    notifier as never,
    runs as never,
  );
  return { ctrl, sessions, sync, notifier, runs };
};
const req = { user: { sub: 'u1' } };
const busy = () =>
  new ConflictException({
    code: INVOICE_SYNC_RUNNING,
    message: 'Đang có lượt',
  });

describe('EinvoiceSyncPortalController', () => {
  it('quyền: đọc cấu hình cần READ, các thao tác khác cần UPDATE', () => {
    const { ctrl } = setup();
    const perm = (name: keyof EinvoiceSyncPortalController) =>
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, ctrl[name])[0].action;
    expect(perm('getConfig')).toBe(ErpAction.READ);
    for (const name of [
      'saveConfig',
      'getCaptcha',
      'login',
      'syncRange',
      'xmlRefetch',
    ] as const)
      expect(perm(name)).toBe(ErpAction.UPDATE);
    expect(
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, ctrl.login)[0].resource,
    ).toBe(ErpResource.INVOICES);
  });

  it('login không trả token ra client', async () => {
    const { ctrl } = setup();
    await expect(
      ctrl.login({ username: 'u', cvalue: 'c', ckey: 'k' }),
    ).resolves.toEqual({
      success: true,
      hasToken: true,
      message: 'ok',
    });
  });

  it('syncRange gọi service V2 với chiều, kỳ, người chạy và runId', async () => {
    const { ctrl, sync } = setup();
    await ctrl.syncRange(
      {
        direction: 'OUT',
        dateFrom: '2026-12-01',
        dateTo: '2026-12-31',
        runId: 'r1',
      },
      req,
    );
    expect(sync.syncRange).toHaveBeenCalledWith({
      direction: 'OUT',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      actorId: 'u1',
      runId: 'r1',
    });
  });

  it('đang có lượt cùng chiều: 409 kèm runId của lượt đang chạy', async () => {
    const { ctrl, sync, runs } = setup();
    sync.syncRange.mockRejectedValueOnce(busy());
    const err = await ctrl
      .syncRange(
        { direction: 'IN', dateFrom: '2026-12-01', dateTo: '2026-12-31' },
        req,
      )
      .catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse()).toMatchObject({
      code: INVOICE_SYNC_RUNNING,
      runId: 'running-1',
    });
    expect(runs.findRunningId).toHaveBeenCalledWith(
      ['gdt-range', 'xml-refetch'],
      'IN',
    );
  });

  it('lỗi xác thực Cổng: báo người bấm rồi trả 400 với mã lỗi', async () => {
    const { ctrl, sync, notifier } = setup();
    sync.syncRange.mockRejectedValueOnce(
      new BadRequestException('GDT_TOKEN_EXPIRED'),
    );
    notifier.manualSyncFailed.mockResolvedValueOnce(true);
    await expect(
      ctrl.syncRange(
        { direction: 'IN', dateFrom: '2026-12-01', dateTo: '2026-12-31' },
        req,
      ),
    ).rejects.toThrow('GDT_TOKEN_EXPIRED');
    expect(notifier.manualSyncFailed).toHaveBeenCalledWith(
      'u1',
      'GDT_TOKEN_EXPIRED',
    );
  });

  it('xmlRefetch: dùng phiên đã lưu, truyền người chạy; 409 cũng kèm runId', async () => {
    const { ctrl, sync } = setup();
    await ctrl.xmlRefetch({ direction: 'OUT', runId: 'r2' }, req);
    expect(sync.bulkDownloadXml).toHaveBeenCalledWith(
      undefined,
      undefined,
      'OUT',
      'r2',
      'u1',
    );
    sync.bulkDownloadXml.mockRejectedValueOnce(busy());
    const err = await ctrl
      .xmlRefetch({ direction: 'OUT' }, req)
      .catch((e) => e);
    expect(err.getResponse()).toMatchObject({ runId: 'running-1' });
  });

  it('captcha không trả đáp án (text)', async () => {
    const { ctrl } = setup();
    await expect(ctrl.getCaptcha()).resolves.toEqual({
      content: '<svg/>',
      key: 'k',
    });
  });
});
