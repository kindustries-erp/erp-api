import { ConflictException, NotFoundException } from '@nestjs/common';

import { InvoiceOriginalPdfFacade } from './invoice-original-pdf.facade';

const flush = () => new Promise((r) => setImmediate(r));

describe('InvoiceOriginalPdfFacade (ủy quyền V2)', () => {
  const syncRepo = {
    create: jest.fn((dto) => ({ ...dto })),
    save: jest.fn(async (e) => ({ id: 'sync-1', ...e })),
    update: jest.fn().mockResolvedValue(undefined),
    findOne: jest.fn(),
  };
  const pdf = {
    downloadOne: jest.fn(),
    uploadManual: jest.fn(),
    getLookupInfo: jest.fn(),
  };
  const batch = { start: jest.fn() };
  const facade = new InvoiceOriginalPdfFacade(
    syncRepo as any,
    pdf as any,
    batch as any,
  );

  beforeEach(() => jest.clearAllMocks());

  it('download một HĐ gọi V2 và giữ response V1', async () => {
    pdf.downloadOne.mockResolvedValue({
      invoiceId: 'inv-1',
      invoiceNo: '12',
      success: true,
      via: 'MISA',
      pdfSource: 'provider_original',
      pdfFileKey: 'invoices/pdf/inv-1.pdf',
      pdfError: null,
    });
    await expect(facade.downloadForInvoice('inv-1')).resolves.toEqual({
      invoiceId: 'inv-1',
      invoiceNo: '12',
      success: true,
      pdfSource: 'provider_original',
      pdfFileKey: 'invoices/pdf/inv-1.pdf',
      pdfError: null,
    });
  });

  it('sync-advanced: tạo phiên V1, chạy lô V2 theo chiều, cập nhật số đếm và completed', async () => {
    let finish!: (c: unknown) => void;
    batch.start.mockImplementation(async (params) => {
      await params.onProgress({ total: 2, success: 1, failed: 0, skipped: 0 });
      return {
        runId: 'run-9',
        total: 2,
        completion: new Promise((r) => (finish = r)),
      };
    });
    const res = await facade.startAdvancedSync({
      companyTaxCode: '0101',
      syncType: 'sold',
      fromDate: '2026-12-01',
      toDate: '2026-12-31T00:00:00.000Z',
      runId: 'run-9',
    });
    expect(res).toEqual({
      syncId: 'sync-1',
      totalFound: 2,
      status: 'in_progress',
      runId: 'run-9',
    });
    expect(batch.start).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: 'OUT',
        dateFrom: '2026-12-01',
        dateTo: '2026-12-31',
        includeFailed: true,
        runId: 'run-9',
      }),
    );
    expect(syncRepo.update).toHaveBeenCalledWith('sync-1', {
      totalPdfSuccess: 1,
      totalPdfFailed: 0,
    });
    finish({ total: 2, success: 1, failed: 1, skipped: 0 });
    await flush();
    expect(syncRepo.update).toHaveBeenLastCalledWith('sync-1', {
      status: 'completed',
      totalPdfSuccess: 1,
      totalPdfFailed: 1,
    });
  });

  it('sync-advanced: includeFailed=false được chuyển tiếp; khóa bận thì phiên failed và 409', async () => {
    batch.start.mockRejectedValueOnce(new ConflictException('busy'));
    await expect(
      facade.startAdvancedSync({
        companyTaxCode: '0101',
        syncType: 'purchase',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        includeFailed: false,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(batch.start).toHaveBeenCalledWith(
      expect.objectContaining({ direction: 'IN', includeFailed: false }),
    );
    expect(syncRepo.update).toHaveBeenCalledWith('sync-1', {
      status: 'failed',
      errorMessage: 'busy',
    });
  });

  it('lượt lô lỗi giữa chừng thì phiên failed', async () => {
    batch.start.mockResolvedValue({
      runId: 'r',
      total: 1,
      completion: Promise.reject(new Error('crash')),
    });
    await facade.startAdvancedSync({
      companyTaxCode: '0101',
      syncType: 'purchase',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    await flush();
    expect(syncRepo.update).toHaveBeenLastCalledWith('sync-1', {
      status: 'failed',
      errorMessage: 'crash',
    });
  });

  it('upload tay và tra cứu chuyển sang V2', async () => {
    const buf = Buffer.from('%PDF-1.7');
    pdf.uploadManual.mockResolvedValue({ invoiceId: 'inv-1' });
    pdf.getLookupInfo.mockResolvedValue({ providerCode: 'MISA' });
    await facade.uploadManualPdf('inv-1', buf);
    await facade.getLookupInfo('inv-1');
    expect(pdf.uploadManual).toHaveBeenCalledWith('inv-1', buf);
    expect(pdf.getLookupInfo).toHaveBeenCalledWith('inv-1');
  });

  it('sync-status không thấy phiên thì 404', async () => {
    syncRepo.findOne.mockResolvedValue(null);
    await expect(facade.getSyncStatus('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
