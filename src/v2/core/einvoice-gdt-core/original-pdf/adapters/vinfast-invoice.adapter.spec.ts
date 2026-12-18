import { DigitCaptchaOcrService } from '../captcha-ocr/digit-captcha-ocr.service';
import { ProviderAdapterRegistry } from './provider-adapter.registry';
import { VinfastInvoiceAdapter } from './vinfast-invoice.adapter';
import { VINFAST_XML } from './testing/vinfast-invoice.fixtures';

jest.mock('../fetch-with-retry.helper', () => ({
  fetchWithRetry: (url: string, init?: RequestInit) => fetch(url, init),
}));

const PAGE = `<form><input name="__RequestVerificationToken" type="hidden" value="tok-1" /></form>`;
const FOUND = `<a href="/BaseVin/downloadPDF?checkCode=QUJD+ZA==">Tải PDF</a>`;
const NOT_FOUND = `<div>Không tìm thấy hóa đơn, vui lòng nhập đúng thông tin tra cứu!</div>`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);
const PDF = Buffer.from('%PDF-1.4 test');

const reply = (body: string | Buffer, status = 200, cookie?: string) => {
  const headers = new Headers();
  if (cookie) headers.append('set-cookie', cookie);
  const payload = typeof body === 'string' ? body : new Uint8Array(body);
  return new Response(payload, { status, headers });
};

describe('VinfastInvoiceAdapter', () => {
  const originalFetch = global.fetch;
  let ocr: { recognize: jest.Mock };
  let registry: { register: jest.Mock };
  let adapter: VinfastInvoiceAdapter;
  let fetchMock: jest.Mock;
  let postResults: string[];

  const params = { invoiceNo: '73128', xmlContent: VINFAST_XML };

  beforeEach(() => {
    ocr = { recognize: jest.fn().mockResolvedValue('1234') };
    registry = { register: jest.fn() };
    adapter = new VinfastInvoiceAdapter(
      ocr as unknown as DigitCaptchaOcrService,
      registry as unknown as ProviderAdapterRegistry,
    );
    (adapter as unknown as { minGapMs: number }).minGapMs = 0;
    postResults = [FOUND];
    fetchMock = jest.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST')
        return Promise.resolve(reply(postResults.shift() ?? NOT_FOUND));
      if (url.includes('/CaptchaVin/Show')) return Promise.resolve(reply(PNG));
      if (url.includes('/BaseVin/downloadPDF'))
        return Promise.resolve(reply(PDF));
      return Promise.resolve(reply(PAGE, 200, 'ASP.NET_SessionId=s1; path=/'));
    });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const posts = () =>
    fetchMock.mock.calls.filter(([, i]) => i?.method === 'POST');

  it('đăng ký vào registry và nhận mã VINFAST', () => {
    adapter.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(adapter);
    expect(adapter.canHandle('vinfast')).toBe(true);
    expect(adapter.canHandle('MISA')).toBe(false);
  });

  it('tra theo Fkey, gửi đúng form và tải PDF bằng checkCode thô', async () => {
    const res = await adapter.downloadOriginalPdf(params);
    expect(res).toMatchObject({ success: true, source: 'provider_original' });
    expect(res.pdfBuffer?.toString()).toContain('%PDF');

    const [url, init] = posts()[0];
    expect(url).toBe(
      'https://e-invoice-tt78.vingroup.net/HomVinNoLogin/SearchByFkey',
    );
    const body = new URLSearchParams(init.body as string);
    expect(Object.fromEntries(body)).toEqual({
      __RequestVerificationToken: 'tok-1',
      strTaxCode: '0202357718',
      strInvPattern: '1/001',
      strInvSerial: 'K26TAM',
      strInvNo: '73128',
      strFkey: 'SAPFIPSF90823792026K26TAM00073128',
      captch: '1234',
    });
    expect(init.headers.Cookie).toBe('ASP.NET_SessionId=s1');
    const pdfUrl = fetchMock.mock.calls.find(([u]) =>
      u.includes('downloadPDF'),
    )[0];
    expect(pdfUrl).toBe(
      'https://e-invoice-tt78.vingroup.net/BaseVin/downloadPDF?checkCode=QUJD+ZA==',
    );
  });

  it('OCR đọc thiếu số thì lấy captcha mới trước khi gửi', async () => {
    ocr.recognize.mockResolvedValueOnce('123').mockResolvedValueOnce('5678');
    const res = await adapter.downloadOriginalPdf(params);
    expect(res.success).toBe(true);
    expect(ocr.recognize).toHaveBeenCalledTimes(2);
    expect(
      new URLSearchParams(posts()[0][1].body as string).get('captch'),
    ).toBe('5678');
  });

  it('thử lại khi cổng báo không thấy, thấy ở lần sau thì thành công', async () => {
    postResults = [NOT_FOUND, FOUND];
    const res = await adapter.downloadOriginalPdf(params);
    expect(res.success).toBe(true);
    expect(posts()).toHaveLength(2);
  });

  it('cổng báo không thấy cả 3 lần thì trả not_found', async () => {
    postResults = [NOT_FOUND, NOT_FOUND, NOT_FOUND];
    const res = await adapter.downloadOriginalPdf(params);
    expect(res).toMatchObject({ success: false, failKind: 'not_found' });
    expect(posts()).toHaveLength(3);
  });

  it('OCR không đọc được captcha nào thì trả retryable và không gửi form', async () => {
    ocr.recognize.mockResolvedValue('12');
    const res = await adapter.downloadOriginalPdf(params);
    expect(res).toMatchObject({ success: false, failKind: 'retryable' });
    expect(posts()).toHaveLength(0);
  });

  it('XML thiếu Fkey thì trả manual, không gọi cổng', async () => {
    const res = await adapter.downloadOriginalPdf({ invoiceNo: '73128' });
    expect(res).toMatchObject({ success: false, failKind: 'manual' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('cổng chặn (Request Rejected) thì trả manual', async () => {
    postResults = ['<title>Request Rejected</title>'];
    const res = await adapter.downloadOriginalPdf(params);
    expect(res).toMatchObject({ success: false, failKind: 'manual' });
  });

  it('lỗi mạng thì trả retryable', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNRESET'));
    const res = await adapter.downloadOriginalPdf(params);
    expect(res).toMatchObject({ success: false, failKind: 'retryable' });
    expect(res.error).toContain('ECONNRESET');
  });

  it('chạy lần lượt: lượt sau chỉ gọi cổng khi lượt trước xong', async () => {
    const order: string[] = [];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        order.push(
          `post:${new URLSearchParams(init.body as string).get('strInvNo')}`,
        );
        return Promise.resolve(reply(FOUND));
      }
      if (url.includes('SearchByFkey')) order.push('page');
      if (url.includes('/CaptchaVin/Show')) return Promise.resolve(reply(PNG));
      if (url.includes('/BaseVin/downloadPDF'))
        return Promise.resolve(reply(PDF));
      return Promise.resolve(reply(PAGE));
    });
    const other = VINFAST_XML.replace(
      '<SHDon>73128</SHDon>',
      '<SHDon>80388</SHDon>',
    );
    await Promise.all([
      adapter.downloadOriginalPdf(params),
      adapter.downloadOriginalPdf({ invoiceNo: '80388', xmlContent: other }),
    ]);
    expect(order).toEqual(['page', 'post:73128', 'page', 'post:80388']);
  });
});
