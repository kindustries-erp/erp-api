import { BadRequestException, ConflictException } from '@nestjs/common';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction } from '@/v2/core/platform/rbac';

import { INVOICE_SYNC_RUNNING } from '../services/einvoice-sync-lock.service';
import { EinvoiceSyncOriginalPdfController } from './einvoice-sync-original-pdf.controller';

describe('EinvoiceSyncOriginalPdfController', () => {
  const batch = { start: jest.fn() };
  const pdf = {
    downloadOne: jest.fn(),
    uploadManual: jest.fn().mockResolvedValue({ invoiceId: 'i1' }),
    getLookupInfo: jest.fn().mockResolvedValue({ invoiceId: 'i1' }),
  };
  const runs = { findRunningId: jest.fn().mockResolvedValue('run-busy') };
  const ctrl = new EinvoiceSyncOriginalPdfController(
    batch as never,
    pdf as never,
    runs as never,
  );
  const dto = {
    direction: 'IN' as const,
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
  };

  beforeEach(() => jest.clearAllMocks());

  it('phân quyền: tra cứu cần READ, thao tác cần UPDATE', () => {
    const action = (fn: object) =>
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, fn)[0].action;
    expect(action(ctrl.lookupInfo)).toBe(ErpAction.READ);
    expect(action(ctrl.startRun)).toBe(ErpAction.UPDATE);
    expect(action(ctrl.uploadManual)).toBe(ErpAction.UPDATE);
    expect(action(ctrl.downloadOne)).toBe(ErpAction.UPDATE);
  });

  it('bắt đầu lượt: trả runId/total ngay, truyền người chạy và trigger manual', async () => {
    batch.start.mockResolvedValue({
      runId: 'r1',
      total: 3,
      completion: Promise.resolve({}),
    });
    const res = await ctrl.startRun(dto, { user: { sub: 'u1' } });
    expect(res).toEqual({ runId: 'r1', total: 3 });
    expect(batch.start).toHaveBeenCalledWith({
      ...dto,
      includeFailed: false,
      runId: undefined,
      trigger: 'manual',
      userId: 'u1',
    });
  });

  it('lượt cùng chiều đang chạy: 409 kèm runId', async () => {
    batch.start.mockRejectedValue(
      new ConflictException({ code: INVOICE_SYNC_RUNNING, message: 'busy' }),
    );
    const err = await ctrl.startRun(dto, {}).catch((e: ConflictException) => e);
    expect((err as ConflictException).getResponse()).toMatchObject({
      runId: 'run-busy',
    });
    expect(runs.findRunningId).toHaveBeenCalledWith(['original-pdf'], 'IN');
  });

  it('completion lỗi không làm hỏng request', async () => {
    batch.start.mockResolvedValue({
      runId: 'r2',
      total: 0,
      completion: Promise.reject(new Error('x')),
    });
    await expect(ctrl.startRun(dto, {})).resolves.toEqual({
      runId: 'r2',
      total: 0,
    });
  });

  it('tải một hóa đơn: chỉ trả các trường của DTO', async () => {
    pdf.downloadOne.mockResolvedValue({
      invoiceId: 'i1',
      invoiceNo: '7',
      success: true,
      via: 'sinvoice',
      skipped: false,
      pdfSource: 'provider_original',
      pdfFileKey: 'k',
      pdfError: null,
    });
    await expect(ctrl.downloadOne('i1')).resolves.toEqual({
      invoiceId: 'i1',
      invoiceNo: '7',
      success: true,
      pdfSource: 'provider_original',
      pdfFileKey: 'k',
      pdfError: null,
    });
  });

  it('tải tay thiếu tệp thì 400, có tệp thì chuyển buffer cho service', async () => {
    expect(() => ctrl.uploadManual('i1')).toThrow(BadRequestException);
    const buffer = Buffer.from('%PDF');
    await ctrl.uploadManual('i1', { buffer } as never);
    expect(pdf.uploadManual).toHaveBeenCalledWith('i1', buffer);
  });
});
