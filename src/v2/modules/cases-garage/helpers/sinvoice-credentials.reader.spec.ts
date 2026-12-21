import { BadRequestException } from '@nestjs/common';
import {
  readSinvoiceCredentials,
  sinvoiceEnvCredentials,
} from './sinvoice-credentials.reader';

const cfg = {
  supplierTaxCode: '0318334886-003',
  username: '0318334886-003',
  password: null as string | null,
  appKid: 'APP',
  appKey: 'KEY',
  apiUrl: null,
  templateCode: '1/001',
  invoiceSeries: 'C26TAA',
  invoiceType: null,
};
const manager = (row: unknown) =>
  ({ findOne: jest.fn().mockResolvedValue(row) }) as never;

describe('sinvoiceEnvCredentials', () => {
  const base = {
    SINVOICE_SUPPLIER_TAX_CODE: '0100109106-509',
    SINVOICE_APP_KID: 'TEST_VINVOICE',
    SINVOICE_API_KEY: 'K',
    SINVOICE_TEMPLATE_CODE: '1/337',
    SINVOICE_INVOICE_SERIES: 'K26TGZ',
  };

  it('API key: X-KID = MST khi không đặt SINVOICE_USERNAME, không cần mật khẩu', () => {
    expect(sinvoiceEnvCredentials(base)).toMatchObject({
      supplierTaxCode: '0100109106-509',
      username: '0100109106-509',
      password: null,
      apiKey: { appKid: 'TEST_VINVOICE', kid: '0100109106-509', key: 'K' },
      templateCode: '1/337',
      invoiceSeries: 'K26TGZ',
      invoiceType: '1',
      apiUrl: expect.stringContaining('api-vinvoice.viettel.vn'),
    });
  });

  it('chỉ đặt SINVOICE_USERNAME: MST = tài khoản', () => {
    const { SINVOICE_SUPPLIER_TAX_CODE: _, ...rest } = base;
    expect(
      sinvoiceEnvCredentials({ ...rest, SINVOICE_USERNAME: '0100109106-509' }),
    ).toMatchObject({
      supplierTaxCode: '0100109106-509',
      apiKey: { kid: '0100109106-509' },
    });
  });

  it('không đặt MST lẫn tài khoản: null (đọc DB)', () => {
    expect(sinvoiceEnvCredentials({})).toBeNull();
  });

  it('đặt MST mà thiếu key/mật khẩu hoặc mẫu/ký hiệu: 400 liệt kê biến thiếu', () => {
    expect(() =>
      sinvoiceEnvCredentials({
        SINVOICE_SUPPLIER_TAX_CODE: 'x',
        SINVOICE_TEMPLATE_CODE: '1/001',
      }),
    ).toThrow(
      'còn thiếu: SINVOICE_APP_KID + SINVOICE_API_KEY, SINVOICE_INVOICE_SERIES',
    );
  });

  it('chỉ có mật khẩu: Basic Auth', () => {
    expect(
      sinvoiceEnvCredentials({
        ...base,
        SINVOICE_APP_KID: '',
        SINVOICE_PASSWORD: 'pw',
      }),
    ).toMatchObject({ apiKey: null, password: 'pw' });
  });
});

describe('readSinvoiceCredentials', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = { ...env };
    delete process.env.SINVOICE_SUPPLIER_TAX_CODE;
    delete process.env.SINVOICE_USERNAME;
  });
  afterAll(() => {
    process.env = env;
  });

  it('cấu hình có app_kid + app_key: dùng API key, loại mặc định 1', async () => {
    await expect(readSinvoiceCredentials(manager(cfg))).resolves.toMatchObject({
      apiKey: { appKid: 'APP', kid: '0318334886-003', key: 'KEY' },
      invoiceType: '1',
      apiUrl: expect.stringContaining('api-vinvoice.viettel.vn'),
    });
  });

  it('không key, không mật khẩu: 400; thiếu mẫu/ký hiệu: 400', async () => {
    await expect(
      readSinvoiceCredentials(manager({ ...cfg, appKey: null })),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      readSinvoiceCredentials(manager({ ...cfg, invoiceSeries: ' ' })),
    ).rejects.toThrow('mẫu số và ký hiệu');
    await expect(readSinvoiceCredentials(manager(null))).rejects.toThrow(
      'Chưa cấu hình tài khoản',
    );
  });

  it('chỉ có mật khẩu: Basic Auth', async () => {
    await expect(
      readSinvoiceCredentials(
        manager({ ...cfg, appKid: null, appKey: null, password: 'pw' }),
      ),
    ).resolves.toMatchObject({ apiKey: null, password: 'pw' });
  });
});
