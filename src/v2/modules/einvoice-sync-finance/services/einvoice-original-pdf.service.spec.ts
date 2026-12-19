import { BadRequestException, NotFoundException } from '@nestjs/common';

import { EinvoiceOriginalPdfService } from './einvoice-original-pdf.service';

const PDF = Buffer.from('%PDF-1.7 content');

const makeInvoice = (over: Record<string, unknown> = {}) => ({
  id: 'inv-1',
  invoiceNo: '1853',
  serialNo: 'C26TGA',
  direction: 'IN',
  sellerTaxCode: '0101',
  xmlFileKey: 'x.xml',
  pdfFileKey: null,
  pdfSource: null,
  pdfError: null,
  providerCode: null,
  lookupCode: null,
  lookupUrl: null,
  ...over,
});

describe('EinvoiceOriginalPdfService', () => {
  const update = jest.fn();
  const findOne = jest.fn();
  const manager = { getRepository: () => ({ update }) };
  const dataSource = {
    getRepository: () => ({ findOne }),
    transaction: jest.fn(async (fn: any) => fn(manager)),
  };
  const fetcher = { fetch: jest.fn(), readXml: jest.fn() };
  const detector = { detectFromXml: jest.fn(), detectFromMetadata: jest.fn() };
  const r2 = {
    uploadBuffer: jest.fn(),
    deleteObject: jest.fn().mockResolvedValue(undefined),
  };
  const mirror = { mirror: jest.fn() };
  const registrar = { registerInvoiceFile: jest.fn().mockResolvedValue(true) };
  const service = new EinvoiceOriginalPdfService(
    dataSource as any,
    fetcher as any,
    detector as any,
    r2 as any,
    mirror as any,
    registrar as any,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    update.mockResolvedValue(undefined);
  });

  it('tải thành công: upload key cố định, ghi cột PDF + tra cứu, mirror cùng transaction', async () => {
    const invoice = makeInvoice();
    fetcher.fetch.mockResolvedValue({
      pdf: PDF,
      via: 'MISA',
      lookup: { providerCode: 'MISA', lookupCode: 'ABC', lookupUrl: null },
    });
    const res = await service.downloadOne(invoice as any);

    expect(r2.uploadBuffer).toHaveBeenCalledWith(
      'invoices/pdf/inv-1.pdf',
      PDF,
      'application/pdf',
    );
    expect(update).toHaveBeenCalledWith('inv-1', {
      providerCode: 'MISA',
      lookupCode: 'ABC',
      pdfSource: 'provider_original',
      pdfFileKey: 'invoices/pdf/inv-1.pdf',
      pdfError: null,
      pdfFailKind: null,
      pdfAttempts: 0,
      pdfAttemptedAt: expect.any(Date),
    });
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['inv-1']);
    expect(registrar.registerInvoiceFile).toHaveBeenCalledWith(
      expect.objectContaining({ column: 'pdf_file_key', fileSize: PDF.length }),
    );
    expect(res).toMatchObject({
      success: true,
      via: 'MISA',
      pdfSource: 'provider_original',
      pdfFileKey: 'invoices/pdf/inv-1.pdf',
    });
  });

  it('tải lỗi: ghi failed + lý do, không upload', async () => {
    fetcher.fetch.mockResolvedValue({
      error: 'Captcha sai',
      via: 'VIETTEL',
      lookup: { providerCode: null, lookupCode: null, lookupUrl: null },
    });
    const res = await service.downloadOne(makeInvoice() as any);
    expect(r2.uploadBuffer).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith('inv-1', {
      pdfSource: 'failed',
      pdfError: 'Captcha sai',
      pdfFailKind: 'manual',
      pdfAttempts: 0,
      pdfAttemptedAt: expect.any(Date),
    });
    expect(res).toMatchObject({
      success: false,
      pdfError: 'Captcha sai',
      pdfFailKind: 'manual',
    });
  });

  it('lượt theo lô tăng pdf_attempts và giữ loại lỗi fetcher báo', async () => {
    fetcher.fetch.mockResolvedValue({
      error: 'Lỗi kết nối cổng HILO: fetch failed',
      failKind: 'retryable',
      via: 'HILO',
      lookup: {},
    });
    await service.downloadOne(makeInvoice({ pdfAttempts: 2 }) as any, {
      countAttempt: true,
    });
    expect(update).toHaveBeenCalledWith(
      'inv-1',
      expect.objectContaining({ pdfAttempts: 3, pdfFailKind: 'retryable' }),
    );
  });

  it('NCC trả tệp không phải PDF thì coi là lỗi', async () => {
    fetcher.fetch.mockResolvedValue({
      pdf: Buffer.from('<html>error page</html>'),
      via: 'XML_LINK',
      lookup: {},
    });
    const res = await service.downloadOne(makeInvoice() as any);
    expect(res.success).toBe(false);
    expect(res.pdfError).toContain('không phải PDF');
  });

  it('không ghi đè PDF tải tay trừ khi force', async () => {
    const invoice = makeInvoice({
      pdfSource: 'manual_upload',
      pdfFileKey: 'invoices/pdf/inv-1.pdf',
    });
    const res = await service.downloadOne(invoice as any);
    expect(res).toMatchObject({ success: true, skipped: true });
    expect(fetcher.fetch).not.toHaveBeenCalled();

    fetcher.fetch.mockResolvedValue({ pdf: PDF, via: 'MISA', lookup: {} });
    await service.downloadOne(invoice as any, { force: true });
    expect(fetcher.fetch).toHaveBeenCalled();
  });

  it('transaction lỗi khi chưa có PDF thì xóa file vừa upload', async () => {
    fetcher.fetch.mockResolvedValue({ pdf: PDF, via: 'MISA', lookup: {} });
    update
      .mockRejectedValueOnce(new Error('deadlock'))
      .mockResolvedValue(undefined);
    const res = await service.downloadOne(makeInvoice() as any);
    expect(r2.deleteObject).toHaveBeenCalledWith('invoices/pdf/inv-1.pdf');
    expect(res).toMatchObject({ success: false, pdfError: 'deadlock' });
    expect(update).toHaveBeenLastCalledWith('inv-1', {
      pdfSource: 'failed',
      pdfError: 'deadlock',
      pdfFailKind: 'retryable',
      pdfAttempts: 0,
      pdfAttemptedAt: expect.any(Date),
    });
  });

  it('transaction lỗi khi đã có PDF thì giữ file', async () => {
    fetcher.fetch.mockResolvedValue({ pdf: PDF, via: 'MISA', lookup: {} });
    update
      .mockRejectedValueOnce(new Error('deadlock'))
      .mockResolvedValue(undefined);
    await service.downloadOne(
      makeInvoice({
        pdfFileKey: 'invoices/pdf/inv-1.pdf',
        pdfSource: 'failed',
      }) as any,
      { force: true },
    );
    expect(r2.deleteObject).not.toHaveBeenCalled();
  });

  it('downloadOne theo id: không thấy thì 404', async () => {
    findOne.mockResolvedValue(null);
    await expect(service.downloadOne('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('tải lên tay: kiểm 10MB và chữ ký PDF, ghi manual_upload', async () => {
    findOne.mockResolvedValue(makeInvoice());
    await expect(
      service.uploadManual('inv-1', Buffer.alloc(10 * 1024 * 1024 + 1)),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.uploadManual('inv-1', Buffer.from('hello world!!')),
    ).rejects.toBeInstanceOf(BadRequestException);

    const res = await service.uploadManual('inv-1', PDF);
    expect(res).toEqual({
      invoiceId: 'inv-1',
      pdfFileKey: 'invoices/pdf/inv-1.pdf',
      pdfSource: 'manual_upload',
    });
    expect(update).toHaveBeenCalledWith('inv-1', {
      pdfSource: 'manual_upload',
      pdfFileKey: 'invoices/pdf/inv-1.pdf',
      pdfError: null,
      pdfFailKind: null,
    });
  });

  it('thông tin tra cứu ưu tiên NCC dò từ XML', async () => {
    findOne.mockResolvedValue(makeInvoice({ lookupCode: 'SAVED' }));
    fetcher.readXml.mockResolvedValue('<xml/>');
    detector.detectFromMetadata.mockReturnValue({
      providerCode: 'OTHER',
      providerName: 'Khác',
      msttcgp: null,
      lookupUrl: null,
    });
    detector.detectFromXml.mockReturnValue({
      providerCode: 'MISA',
      providerName: 'MISA meInvoice',
      msttcgp: '0101243150',
      lookupCode: 'FROMXML',
      lookupUrl: 'https://meinvoice.vn/tra-cuu',
      hints: [{ label: 'Mã', value: 'FROMXML' }],
    });
    const info = await service.getLookupInfo('inv-1');
    expect(info).toMatchObject({
      providerCode: 'MISA',
      msttcgp: '0101243150',
      lookupCode: 'SAVED',
      lookupUrl: 'https://meinvoice.vn/tra-cuu',
      hasXml: true,
    });
    expect(info.hints).toHaveLength(1);
  });

  it('thông tin tra cứu bỏ link VinFast cũ (SearchBySalt) đã lưu', async () => {
    findOne.mockResolvedValue(
      makeInvoice({
        providerCode: 'VINFAST',
        lookupUrl: 'https://e-invoice-tt78.vingroup.net/TraCuu/SearchBySalt',
      }),
    );
    fetcher.readXml.mockResolvedValue('');
    detector.detectFromMetadata.mockReturnValue({
      providerCode: 'VINFAST',
      providerName: 'Vingroup / VinFast E-Invoice',
      msttcgp: null,
      lookupUrl:
        'https://e-invoice-tt78.vingroup.net/HomVinNoLogin/SearchByFkey/',
    });
    const info = await service.getLookupInfo('inv-1');
    expect(info.lookupUrl).toBe(
      'https://e-invoice-tt78.vingroup.net/HomVinNoLogin/SearchByFkey/',
    );
  });
});
