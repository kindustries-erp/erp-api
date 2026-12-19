import { OriginalPdfFetcher } from './original-pdf-fetcher';

const PDF = Buffer.from('%PDF-1.7 x');
const base = {
  id: 'inv-1',
  invoiceNo: '1853',
  serialNo: 'C26TGA',
  invoiceDate: '2026-12-01',
  sellerTaxCode: '0318334886-003',
  buyerTaxCode: '0100000000',
  xmlFileKey: 'invoices/xml/inv-1.xml',
  providerCode: null,
  lookupCode: null,
  lookupUrl: null,
};

describe('OriginalPdfFetcher', () => {
  const r2 = { downloadBuffer: jest.fn() };
  const detector = { detectFromXml: jest.fn(), detectFromMetadata: jest.fn() };
  const adapter = { providerCode: 'MISA', downloadOriginalPdf: jest.fn() };
  const xmlLink = { providerCode: 'XML_LINK', downloadOriginalPdf: jest.fn() };
  const adapters = {
    getAdapter: jest.fn((c: string) =>
      c === 'MISA' ? adapter : c === 'XML_LINK' ? xmlLink : undefined,
    ),
  };
  const sinvoice = { fetchPdf: jest.fn() };
  const fetcher = new OriginalPdfFetcher(
    r2 as any,
    detector as any,
    adapters as any,
    sinvoice as any,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    r2.downloadBuffer.mockResolvedValue(Buffer.from('<HDon></HDon>'));
    detector.detectFromXml.mockReturnValue({
      providerCode: 'MISA',
      lookupCode: 'ABC',
      lookupUrl: 'https://meinvoice.vn',
    });
    detector.detectFromMetadata.mockReturnValue({
      providerCode: 'OTHER',
      lookupCode: null,
      lookupUrl: null,
    });
  });

  it('bán ra của công ty: lấy PDF qua S-Invoice, không gọi adapter', async () => {
    sinvoice.fetchPdf.mockResolvedValue({ handled: true, pdf: PDF });
    const res = await fetcher.fetch({ ...base, direction: 'OUT' } as any);
    expect(res).toMatchObject({ pdf: PDF, via: 'S-Invoice' });
    expect(adapter.downloadOriginalPdf).not.toHaveBeenCalled();
  });

  it('S-Invoice báo lỗi thì trả lỗi đó, không thử adapter', async () => {
    sinvoice.fetchPdf.mockResolvedValue({ handled: true, error: 'không có' });
    const res = await fetcher.fetch({ ...base, direction: 'OUT' } as any);
    expect(res).toMatchObject({ error: 'không có', via: 'S-Invoice' });
    expect(adapter.downloadOriginalPdf).not.toHaveBeenCalled();
  });

  it('mua vào: dò NCC từ XML rồi gọi adapter, không gọi S-Invoice', async () => {
    adapter.downloadOriginalPdf.mockResolvedValue({
      success: true,
      pdfBuffer: PDF,
    });
    const res = await fetcher.fetch({ ...base, direction: 'IN' } as any);
    expect(sinvoice.fetchPdf).not.toHaveBeenCalled();
    expect(res).toMatchObject({
      pdf: PDF,
      via: 'MISA',
      lookup: { providerCode: 'MISA', lookupCode: 'ABC' },
    });
    expect(adapter.downloadOriginalPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        lookupCode: 'ABC',
        xmlContent: '<HDon></HDon>',
      }),
    );
  });

  it('bán ra qua NCC khác và NCC không có adapter: dùng link trong XML', async () => {
    sinvoice.fetchPdf.mockResolvedValue({ handled: false });
    detector.detectFromXml.mockReturnValue({
      providerCode: 'BKAV',
      lookupCode: null,
      lookupUrl: null,
    });
    xmlLink.downloadOriginalPdf.mockResolvedValue({
      success: false,
      error: 'XML không có link',
    });
    const res = await fetcher.fetch({ ...base, direction: 'OUT' } as any);
    expect(res).toMatchObject({ error: 'XML không có link', via: 'XML_LINK' });
  });

  it('XML đọc lỗi vẫn chạy tiếp với chuỗi rỗng', async () => {
    r2.downloadBuffer.mockRejectedValue(new Error('NoSuchKey'));
    adapters.getAdapter
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce(undefined);
    const res = await fetcher.fetch({ ...base, direction: 'IN' } as any);
    expect(detector.detectFromXml).not.toHaveBeenCalled();
    expect(res.error).toContain('Chưa có adapter');
  });

  it('NCC đã lưu là OTHER: dò lại từ XML và dùng adapter NCC dò được', async () => {
    adapter.downloadOriginalPdf.mockResolvedValue({
      success: true,
      pdfBuffer: PDF,
    });
    const res = await fetcher.fetch({
      ...base,
      direction: 'IN',
      providerCode: 'OTHER',
      lookupCode: 'OLD',
    } as any);
    expect(detector.detectFromXml).toHaveBeenCalled();
    expect(res).toMatchObject({ pdf: PDF, via: 'MISA' });
    expect(res.lookup).toEqual({
      providerCode: 'MISA',
      lookupCode: 'ABC',
      lookupUrl: 'https://meinvoice.vn',
    });
  });

  it('không có XML: dò NCC theo MST người bán', async () => {
    detector.detectFromMetadata.mockReturnValue({
      providerCode: 'MISA',
      lookupCode: null,
      lookupUrl: 'https://meinvoice.vn',
    });
    adapter.downloadOriginalPdf.mockResolvedValue({
      success: true,
      pdfBuffer: PDF,
    });
    const res = await fetcher.fetch({
      ...base,
      direction: 'IN',
      xmlFileKey: null,
    } as any);
    expect(detector.detectFromXml).not.toHaveBeenCalled();
    expect(detector.detectFromMetadata).toHaveBeenCalledWith(
      null,
      base.sellerTaxCode,
      null,
      null,
    );
    expect(res).toMatchObject({ pdf: PDF, via: 'MISA' });
  });

  it('adapter lỗi: trả failKind (adapter báo hoặc suy từ nội dung lỗi)', async () => {
    adapter.downloadOriginalPdf.mockResolvedValueOnce({
      success: false,
      source: 'failed',
      error: 'Cổng MISA yêu cầu Cloudflare Challenge',
    });
    const a = await fetcher.fetch({ ...base, direction: 'IN' } as any);
    expect(a.failKind).toBe('manual');

    adapter.downloadOriginalPdf.mockResolvedValueOnce({
      success: false,
      source: 'failed',
      error: 'x',
      failKind: 'not_found',
    });
    const b = await fetcher.fetch({ ...base, direction: 'IN' } as any);
    expect(b.failKind).toBe('not_found');
  });

  it('không đọc được XML trên kho lưu trữ: nói rõ trong lỗi', async () => {
    r2.downloadBuffer.mockRejectedValueOnce(new Error('NoSuchKey'));
    xmlLink.downloadOriginalPdf.mockResolvedValueOnce({
      success: false,
      source: 'failed',
      error: 'Không có XML hoặc XML không chứa link tải PDF (DownloadPdf)',
    });
    const res = await fetcher.fetch({ ...base, direction: 'IN' } as any);
    expect(res.error).toContain('không đọc được tệp XML trên kho lưu trữ');
    expect(res.failKind).toBe('manual');
  });
});
