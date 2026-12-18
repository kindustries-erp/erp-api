import { HiloInvoiceAdapter } from './hilo-invoice.adapter';
import { ProviderAdapterRegistry } from './provider-adapter.registry';

describe('HiloInvoiceAdapter', () => {
  let adapter: HiloInvoiceAdapter;
  let mockRegistry: Partial<ProviderAdapterRegistry>;
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockRegistry = { register: jest.fn() };
    adapter = new HiloInvoiceAdapter(mockRegistry as ProviderAdapterRegistry);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('should register on module init and handle HILO/GSM provider', () => {
    adapter.onModuleInit();
    expect(mockRegistry.register).toHaveBeenCalledWith(adapter);
    expect(adapter.canHandle('HILO')).toBe(true);
    expect(adapter.canHandle('hilo')).toBe(true);
    expect(adapter.canHandle('GSM')).toBe(true);
    expect(adapter.canHandle('VIETTEL')).toBe(false);
  });

  it('should return error when searchKey is missing', async () => {
    const res = await adapter.downloadOriginalPdf({
      invoiceNo: '63733313',
      lookupCode: '',
    });
    expect(res.success).toBe(false);
    expect(res.error).toContain('Thiếu mã tra cứu SearchKey');
  });

  it('should download original PDF successfully when search returns ID and pdf is valid', async () => {
    const fakePdf = Buffer.alloc(1000);
    Buffer.from('%PDF-1.4 GSM original e-invoice stream').copy(fakePdf);

    const arrayBuffer = fakePdf.buffer.slice(
      fakePdf.byteOffset,
      fakePdf.byteOffset + fakePdf.byteLength,
    );

    // Mock 3 lần gọi: home, search, getPdf
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: jest
          .fn()
          .mockResolvedValue(
            'name="__RequestVerificationToken" type="hidden" value="mock-token"',
          ),
        headers: { get: jest.fn().mockReturnValue('token=123; path=/') },
      })
      .mockResolvedValueOnce({
        ok: true,
        text: jest
          .fn()
          .mockResolvedValue(
            "ShowInvTemplate('mock-inv-id-123', '1C26MHD_63733313')",
          ),
      })
      .mockResolvedValueOnce({
        ok: true,
        arrayBuffer: jest.fn().mockResolvedValue(arrayBuffer),
      });

    global.fetch = fetchMock as any;

    const res = await adapter.downloadOriginalPdf({
      invoiceNo: '63733313',
      lookupCode: '01M3XAJM2R6SP3BASMMCBJ9K2N',
    });

    expect(res.success).toBe(true);
    expect(res.source).toBe('provider_original');
    expect(res.pdfBuffer?.toString()).toContain('%PDF');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('should return error when invoice not found in search result', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: jest
          .fn()
          .mockResolvedValue('name="__RequestVerificationToken" value="token"'),
        headers: { get: jest.fn().mockReturnValue(null) },
      })
      .mockResolvedValueOnce({
        ok: true,
        text: jest.fn().mockResolvedValue('<div>Không tìm thấy hóa đơn</div>'),
      });

    global.fetch = fetchMock as any;

    const res = await adapter.downloadOriginalPdf({
      invoiceNo: '63733313',
      lookupCode: 'INVALID_KEY',
    });

    expect(res.success).toBe(false);
    expect(res.error).toContain('Không tìm thấy hóa đơn trên cổng HILO');
  });

  const home = (cookies: string[]) => ({
    ok: true,
    status: 200,
    text: jest
      .fn()
      .mockResolvedValue(
        'name="__RequestVerificationToken" type="hidden" value="t"',
      ),
    headers: { getSetCookie: () => cookies, get: () => null },
  });

  it('lookup_url có / cuối: không ghép thành // và gửi đủ cookie cổng cấp', async () => {
    const pdf = Buffer.alloc(800);
    Buffer.from('%PDF-1.7').copy(pdf);
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        home(['.AspNetCore.Antiforgery.x=a1; path=/', 'TempData=b2; path=/']),
      )
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue("ShowInvTemplate('inv-1'"),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        arrayBuffer: jest.fn().mockResolvedValue(pdf),
      });
    global.fetch = fetchMock as any;

    const res = await adapter.downloadOriginalPdf({
      invoiceNo: '1',
      lookupCode: 'K',
      lookupUrl: 'https://gsm-einvoice.hilo.com.vn/',
    });

    expect(res.success).toBe(true);
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://gsm-einvoice.hilo.com.vn/',
    );
    expect(fetchMock.mock.calls[1][1].headers.Cookie).toBe(
      '.AspNetCore.Antiforgery.x=a1; TempData=b2',
    );
    expect(fetchMock.mock.calls[2][0]).toBe(
      'https://gsm-einvoice.hilo.com.vn/Inv/GetPdf?ID=inv-1',
    );
  });

  it('cổng trả 4xx khi tra cứu: lỗi tạm, không báo "không tìm thấy"', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(home([]))
      .mockResolvedValueOnce({ ok: false, status: 404 }) as any;
    const res = await adapter.downloadOriginalPdf({
      invoiceNo: '1',
      lookupCode: 'K',
    });
    expect(res).toMatchObject({ success: false, failKind: 'retryable' });
    expect(res.error).toContain('HTTP 404');
  });

  it('cổng trả 200 mà không có hóa đơn: not_found', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(home([]))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue('<table></table>'),
      }) as any;
    const res = await adapter.downloadOriginalPdf({
      invoiceNo: '1',
      lookupCode: 'K',
    });
    expect(res.failKind).toBe('not_found');
  });
});
