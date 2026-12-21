import { SinvoiceService } from './sinvoice.service';
import type { SinvoiceConfig } from './entities/sinvoice-config.entity';

function setup(existing: Partial<SinvoiceConfig> | null) {
  const repo = {
    update: jest.fn().mockResolvedValue(undefined),
    findOne: jest.fn().mockResolvedValue(existing),
    create: jest.fn((v: Partial<SinvoiceConfig>) => ({ ...v })),
    save: jest.fn((v: Partial<SinvoiceConfig>) => Promise.resolve(v)),
  };
  const service = new SinvoiceService(repo as never, {} as never);
  jest
    .spyOn(
      service as unknown as {
        testSinvoiceConnectionWithConfig: () => Promise<{ ok: boolean }>;
      },
      'testSinvoiceConnectionWithConfig',
    )
    .mockResolvedValue({ ok: true });
  return { service, repo };
}

const row = {
  id: 'cfg1',
  supplierTaxCode: '0318334886-003',
  username: 'user',
  password: 'secret',
  appKey: 'APIKEY',
  appKid: 'TEST_VINVOICE',
  apiUrl: 'https://api',
  environment: 'production',
  templateCode: '1/001',
  invoiceSeries: 'C26TBV',
  invoiceType: '1',
  isActive: true,
} as SinvoiceConfig;

describe('SinvoiceService – cấu hình', () => {
  it('GET config không trả mật khẩu, có mẫu/ký hiệu/loại', async () => {
    const { service } = setup(row);
    const c = await service.getConfigEndpoint();
    expect(c).toMatchObject({
      password: null,
      hasPassword: true,
      appKid: 'TEST_VINVOICE',
      hasAppKey: true,
      templateCode: '1/001',
      invoiceSeries: 'C26TBV',
      invoiceType: '1',
    });
    expect(JSON.stringify(c)).not.toContain('secret');
    expect(JSON.stringify(c)).not.toContain('APIKEY');
  });

  it('lưu: mật khẩu rỗng giữ mật khẩu cũ; ghi mẫu/ký hiệu; response che mật khẩu', async () => {
    const { service, repo } = setup({ ...row });
    const r = await service.saveConfig({
      password: '',
      appKey: '',
      templateCode: ' 1/002 ',
      invoiceSeries: 'K26TAA',
    });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        password: 'secret',
        appKey: 'APIKEY',
        appKid: 'TEST_VINVOICE',
        templateCode: '1/002',
        invoiceSeries: 'K26TAA',
        invoiceType: '1',
      }),
    );
    expect(r.data).toMatchObject({
      password: null,
      hasPassword: true,
      appKey: null,
      hasAppKey: true,
    });
  });

  it('lưu mới khi chưa có cấu hình: loại mặc định 1', async () => {
    const { service, repo } = setup(null);
    await service.saveConfig({ supplierTaxCode: 'x', password: 'p' });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ invoiceType: '1', templateCode: null }),
    );
  });
});
