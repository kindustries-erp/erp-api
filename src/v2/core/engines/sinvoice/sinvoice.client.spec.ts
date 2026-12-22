import {
  SinvoiceApiError,
  SinvoiceClient,
  readSinvoiceError,
  type FetchLike,
} from './sinvoice.client';
import type {
  SinvoiceCredentials,
  SinvoiceInvoicePayload,
} from './sinvoice.types';

const creds: SinvoiceCredentials = {
  apiUrl: 'https://api.test/api/',
  username: '0100109106-899',
  password: 'pw',
  supplierTaxCode: '0100109106-899',
  templateCode: '1/001',
  invoiceSeries: 'C26TBV',
  invoiceType: '1',
};
const payload = { generalInvoiceInfo: {} } as SinvoiceInvoicePayload;

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: Parameters<FetchLike>[1] }> = [];
  const impl: FetchLike = (url, init) => {
    calls.push({ url, init });
    return Promise.resolve({
      status,
      ok: status < 300,
      text: () =>
        Promise.resolve(typeof body === 'string' ? body : JSON.stringify(body)),
    });
  };
  return { impl, calls };
}

describe('readSinvoiceError', () => {
  it('thành công khi HTTP 2xx và errorCode rỗng hoặc null', () => {
    expect(readSinvoiceError(200, { errorCode: '', result: {} })).toBeNull();
    expect(readSinvoiceError(200, { errorCode: null })).toBeNull();
  });

  it('errorCode trong body 200 vẫn là lỗi', () => {
    const e = readSinvoiceError(200, {
      errorCode: 'INVOICE_SERIAL_NOT_FOUND',
      description: 'x',
    });
    expect(e?.code).toBe('INVOICE_SERIAL_NOT_FOUND');
    expect(e?.message).toContain('Ký hiệu hóa đơn');
  });

  it('dạng {code,message,data}: dịch TRANSACTION_UUID_INVALID', () => {
    const e = readSinvoiceError(400, {
      code: 400,
      message: 'TRANSACTION_UUID_INVALID',
      data: 'Transaction Uuid đã được dùng để lập hóa đơn',
      errorCode: null,
    });
    expect(e?.code).toBe('TRANSACTION_UUID_INVALID');
    expect(e?.message).toBe('Mã giao dịch đã được dùng để lập hóa đơn.');
  });

  it('401 (captcha, sai mật khẩu) và 500 GENERAL có thông báo riêng', () => {
    expect(
      readSinvoiceError(401, { message: 'unauthorized' })?.message,
    ).toContain('từ chối xác thực');
    expect(readSinvoiceError(500, { message: 'GENERAL' })?.message).toContain(
      'lỗi chung',
    );
  });

  it('mã lạ: ghép mã và mô tả', () => {
    expect(
      readSinvoiceError(400, { message: 'ABC', data: 'chi tiết' })?.message,
    ).toBe('SInvoice báo lỗi ABC: chi tiết');
  });
});

describe('SinvoiceClient', () => {
  it('createDraft gọi đúng endpoint, Basic Auth, JSON', async () => {
    const f = fakeFetch(200, { errorCode: '', description: '', result: {} });
    await new SinvoiceClient(creds, f.impl).createDraft(payload);
    expect(f.calls[0].url).toBe(
      'https://api.test/api/InvoiceAPI/InvoiceWS/createOrUpdateInvoiceDraft/0100109106-899',
    );
    expect(f.calls[0].init.headers.Authorization).toBe(
      `Basic ${Buffer.from('0100109106-899:pw').toString('base64')}`,
    );
    expect(f.calls[0].init.headers['Content-Type']).toBe('application/json');
  });

  it('searchByTransactionUuid gửi form-urlencoded và trả result', async () => {
    const f = fakeFetch(200, {
      errorCode: null,
      result: [{ invoiceNo: 'C26TBV', status: 'Hóa đơn gốc nháp' }],
    });
    const r = await new SinvoiceClient(creds, f.impl).searchByTransactionUuid(
      'GR-1-CUS-1',
    );
    expect(f.calls[0].init.body).toBe(
      'supplierTaxCode=0100109106-899&transactionUuid=GR-1-CUS-1',
    );
    expect(r).toEqual([{ invoiceNo: 'C26TBV', status: 'Hóa đơn gốc nháp' }]);
  });

  it('previewDraft trả base64; thiếu file thì lỗi', async () => {
    const ok = fakeFetch(200, {
      errorCode: null,
      fileName: 'a.pdf',
      fileToBytes: 'JVBE',
    });
    await expect(
      new SinvoiceClient(creds, ok.impl).previewDraft(payload),
    ).resolves.toEqual({ fileName: 'a.pdf', base64: 'JVBE' });
    const empty = fakeFetch(200, { errorCode: null });
    await expect(
      new SinvoiceClient(creds, empty.impl).previewDraft(payload),
    ).rejects.toBeInstanceOf(SinvoiceApiError);
  });

  it('lỗi HTTP ném SinvoiceApiError đã dịch', async () => {
    const f = fakeFetch(400, {
      code: 400,
      message: 'TRANSACTION_UUID_INVALID',
    });
    await expect(
      new SinvoiceClient(creds, f.impl).createDraft(payload),
    ).rejects.toMatchObject({
      code: 'TRANSACTION_UUID_INVALID',
      httpStatus: 400,
    });
  });

  it('có API key: gửi APP-KID/X-KID/X-API-KEY, không gửi Basic', async () => {
    const f = fakeFetch(200, { errorCode: '', result: {} });
    await new SinvoiceClient(
      {
        ...creds,
        password: null,
        apiKey: { appKid: 'TEST_VINVOICE', kid: '0100109106-509', key: 'K' },
      },
      f.impl,
    ).createDraft(payload);
    expect(f.calls[0].init.headers).toMatchObject({
      'APP-KID': 'TEST_VINVOICE',
      'X-KID': '0100109106-509',
      'X-API-KEY': 'K',
    });
    expect(f.calls[0].init.headers).not.toHaveProperty('Authorization');
  });

  it('tra mã không tồn tại: 400 NOT_FOUND_DATA thành danh sách rỗng', async () => {
    const f = fakeFetch(400, {
      code: 400,
      message: 'NOT_FOUND_DATA',
      data: 'Không tìm thấy bản ghi',
    });
    await expect(
      new SinvoiceClient(creds, f.impl).searchByTransactionUuid('KHONGCO-123'),
    ).resolves.toEqual([]);
  });

  describe('findInvoiceId', () => {
    const q = {
      transactionUuid: 'GR-1-BH1-abc',
      date: '2026-12-22',
      invoiceSeries: 'C26TBV',
    };

    it('lọc theo ngày, ký hiệu và khớp đúng mã giao dịch', async () => {
      const f = fakeFetch(200, {
        errorCode: null,
        invoices: [
          { invoiceId: 1, transactionUuid: 'GR-1-BH1-khac' },
          { invoiceId: 1037317291, transactionUuid: 'GR-1-BH1-abc' },
        ],
      });
      await expect(
        new SinvoiceClient(creds, f.impl).findInvoiceId(q),
      ).resolves.toBe('1037317291');
      expect(f.calls[0].url).toBe(
        'https://api.test/api/InvoiceAPI/InvoiceUtilsWS/getInvoices/0100109106-899',
      );
      expect(JSON.parse(f.calls[0].init.body)).toEqual({
        startDate: '2026-12-22',
        endDate: '2026-12-22',
        invoiceSeri: 'C26TBV',
        rowPerPage: 1000,
        pageNum: 1,
      });
    });

    it('không khớp mã hoặc NOT_FOUND_DATA: null; lỗi khác vẫn ném', async () => {
      const run = (status: number, body: unknown) =>
        new SinvoiceClient(creds, fakeFetch(status, body).impl).findInvoiceId(
          q,
        );
      await expect(
        run(200, { invoices: [{ invoiceId: 1, transactionUuid: null }] }),
      ).resolves.toBeNull();
      await expect(
        run(400, { code: 400, message: 'NOT_FOUND_DATA' }),
      ).resolves.toBeNull();
      await expect(run(500, { message: 'GENERAL' })).rejects.toBeInstanceOf(
        SinvoiceApiError,
      );
    });
  });

  it('hết thời gian chờ: timeout = true', async () => {
    const hang: FetchLike = (_u, init) =>
      new Promise((_r, reject) =>
        init.signal?.addEventListener('abort', () =>
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        ),
      );
    await expect(
      new SinvoiceClient(creds, hang, 10).createDraft(payload),
    ).rejects.toMatchObject({ timeout: true });
  });
});
