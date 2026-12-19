import { NotFoundException } from '@nestjs/common';

import { EinvoiceSingleDetailSyncService } from './einvoice-single-detail-sync.service';

const setup = () => {
  const sessions = { ensureSession: jest.fn(async () => ({ token: 't' })) };
  const store = {
    findById: jest.fn(
      async (): Promise<object | null> => ({
        id: 'i1',
        invoiceNo: '12',
        direction: 'IN',
      }),
    ),
  };
  const details = {
    syncOne: jest.fn(async (_i: unknown, _s: unknown, options: any) => {
      options.report({ stage: 'detail', level: 'success', message: 'ok' });
      options.report({ stage: 'xml', level: 'warn', message: 'thiếu XML' });
    }),
  };
  const hooks = { run: jest.fn() };
  const service = new EinvoiceSingleDetailSyncService(
    sessions as any,
    store as any,
    details as any,
    hooks as any,
    { progress$: {} } as any,
  );
  return { service, sessions, store, details, hooks };
};

describe('EinvoiceSingleDetailSyncService', () => {
  it('đồng bộ xong: trả cảnh báo của từng bước và chạy hook', async () => {
    const { service, hooks } = setup();
    await expect(service.sync('i1')).resolves.toEqual({
      id: 'i1',
      detailSynced: true,
      warnings: ['thiếu XML'],
    });
    expect(hooks.run).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'detail', invoiceIds: ['i1'] }),
    );
  });

  it('không có phiên Cổng: báo lỗi, không trả thành công giả', async () => {
    const { service, sessions, details } = setup();
    sessions.ensureSession.mockRejectedValueOnce(new Error('hết hạn'));
    await expect(service.sync('i1')).rejects.toThrow(
      'EINVOICE_PORTAL_SESSION_REQUIRED',
    );
    expect(details.syncOne).not.toHaveBeenCalled();
  });

  it('lỗi khi tải từ Cổng: báo mã lỗi chung, không chạy hook', async () => {
    const { service, details, hooks } = setup();
    details.syncOne.mockRejectedValueOnce(new Error('ECONNRESET'));
    await expect(service.sync('i1')).rejects.toThrow(
      'EINVOICE_DETAIL_SYNC_FAILED',
    );
    expect(hooks.run).not.toHaveBeenCalled();
  });

  it('không có hóa đơn: 404', async () => {
    const { service, store } = setup();
    store.findById.mockResolvedValueOnce(null);
    await expect(service.sync('x')).rejects.toBeInstanceOf(NotFoundException);
  });
});
