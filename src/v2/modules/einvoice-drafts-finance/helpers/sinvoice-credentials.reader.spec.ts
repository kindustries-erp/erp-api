import { BadRequestException } from '@nestjs/common';
import { CompanyProfileManagement } from '@/v2/modules/company-profile-management/entities/company-profile-management.entity';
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
const COMPANY_TAX_CODE = '0318334886-003';
const manager = (row: unknown, taxCode: string | null = COMPANY_TAX_CODE) =>
  ({
    findOne: jest.fn((entity: unknown) =>
      Promise.resolve(entity === CompanyProfileManagement ? { taxCode } : row),
    ),
  }) as never;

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

  it('chỉ đặt SINVOICE_USERNAME: MST lấy từ Thông tin công ty; thiếu MST công ty thì 400', () => {
    const { SINVOICE_SUPPLIER_TAX_CODE: _, ...rest } = base;
    const env = { ...rest, SINVOICE_USERNAME: 'tk-greenway' };
    expect(sinvoiceEnvCredentials(env, COMPANY_TAX_CODE)).toMatchObject({
      supplierTaxCode: COMPANY_TAX_CODE,
      apiKey: { kid: 'tk-greenway' },
    });
    expect(() => sinvoiceEnvCredentials(env)).toThrow('Thông tin công ty');
  });

  it('tài khoản test mà không ghi đè MST: 400; có ghi đè thì ưu tiên hơn MST công ty', () => {
    const { SINVOICE_SUPPLIER_TAX_CODE: _, ...rest } = base;
    expect(() =>
      sinvoiceEnvCredentials(
        { ...rest, SINVOICE_USERNAME: '0100109106-509' },
        COMPANY_TAX_CODE,
      ),
    ).toThrow('SINVOICE_SUPPLIER_TAX_CODE=0100109106-509');
    expect(sinvoiceEnvCredentials(base, COMPANY_TAX_CODE)).toMatchObject({
      supplierTaxCode: '0100109106-509',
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
    ).toThrow('còn thiếu: SINVOICE_PASSWORD, SINVOICE_INVOICE_SERIES');
  });

  it('có cả mật khẩu và API key: dùng tài khoản/mật khẩu', () => {
    expect(
      sinvoiceEnvCredentials({
        ...base,
        SINVOICE_USERNAME: 'tk',
        SINVOICE_PASSWORD: 'pw',
      }),
    ).toMatchObject({ username: 'tk', password: 'pw', apiKey: null });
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

  it('chưa có mật khẩu, có app_kid + app_key: dùng API key, loại mặc định 1', async () => {
    await expect(readSinvoiceCredentials(manager(cfg))).resolves.toMatchObject({
      apiKey: { appKid: 'APP', kid: '0318334886-003', key: 'KEY' },
      invoiceType: '1',
      apiUrl: expect.stringContaining('api-vinvoice.viettel.vn'),
    });
  });

  it('MST theo Thông tin công ty, thiếu thì theo cấu hình; tài khoản giữ theo cấu hình', async () => {
    const row = { ...cfg, supplierTaxCode: 'MST-CU', username: 'tk' };
    await expect(readSinvoiceCredentials(manager(row))).resolves.toMatchObject({
      supplierTaxCode: COMPANY_TAX_CODE,
      username: 'tk',
    });
    await expect(
      readSinvoiceCredentials(manager(row, null)),
    ).resolves.toMatchObject({ supplierTaxCode: 'MST-CU' });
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

  it('có cả mật khẩu và API key: dùng tài khoản/mật khẩu', async () => {
    await expect(
      readSinvoiceCredentials(
        manager({ ...cfg, username: 'tk', password: 'pw' }),
      ),
    ).resolves.toMatchObject({ username: 'tk', password: 'pw', apiKey: null });
  });

  it('chỉ có mật khẩu: Basic Auth', async () => {
    await expect(
      readSinvoiceCredentials(
        manager({ ...cfg, appKid: null, appKey: null, password: 'pw' }),
      ),
    ).resolves.toMatchObject({ apiKey: null, password: 'pw' });
  });
});
