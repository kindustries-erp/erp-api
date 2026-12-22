import { EinvoiceDetailSyncService } from './einvoice-detail-sync.service';
import type { RunLine } from './einvoice-sync-run-reporter';

let mockItemText: string | undefined;
jest.mock('../helpers/portal-detail-payload.mapper', () => ({
  mapPortalDetail: () => ({ items: [{}, { description: mockItemText }] }),
}));

const invoice = (over: Record<string, unknown> = {}) =>
  ({
    id: 'inv1',
    invoiceNo: '100',
    serialNo: 'C26',
    direction: 'IN',
    sellerTaxCode: '0101',
    buyerTaxCode: '0202',
    invoiceDate: '2026-12-16',
    taxInvoiceStatus: 1,
    xmlFileKey: null,
    ...over,
  }) as any;

function setup(current = invoice()) {
  const client = {
    fetchDetail: jest.fn(async () => ({ hdhhdvu: [] })),
    downloadXml: jest.fn(async () => Buffer.from('<xml/>')),
    fetchRelative: jest.fn(async () => ({ shdgoc: 90 })),
  };
  const store = {
    applyDetail: jest.fn(),
    findById: jest.fn(async () => current),
    setXmlKey: jest.fn(),
    linkOriginal: jest.fn(async () => invoice({ id: 'orig', invoiceNo: '90' })),
  };
  const r2 = { uploadBuffer: jest.fn() };
  const registrar = { registerInvoiceFile: jest.fn() };
  const service = new EinvoiceDetailSyncService(
    { client } as any,
    store as any,
    r2 as any,
    registrar as any,
  );
  const lines: RunLine[] = [];
  const report = (l: RunLine) => lines.push(l);
  return { service, client, store, lines, report };
}

describe('EinvoiceDetailSyncService.syncOne', () => {
  it('báo JSON (số dòng) và XML đã lưu cho hóa đơn thường', async () => {
    const { service, store, lines, report } = setup();
    await service.syncOne(
      invoice(),
      { token: 't' },
      {
        xml: 'always',
        pauseMs: 0,
        report,
      },
    );
    expect(store.applyDetail).toHaveBeenCalledTimes(1);
    expect(store.setXmlKey).toHaveBeenCalledTimes(1);
    expect(lines.map((l) => [l.stage, l.level])).toEqual([
      ['detail', 'success'],
      ['xml', 'success'],
    ]);
    expect(lines[0].message).toContain('2 dòng hàng');
  });

  it('không có JSON, đã có XML: báo cảnh báo và bỏ qua tải lại', async () => {
    const { service, client, lines, report } = setup(
      invoice({ xmlFileKey: 'k' }),
    );
    client.fetchDetail.mockResolvedValueOnce(null as any);
    await service.syncOne(
      invoice({ xmlFileKey: 'k' }),
      { token: 't' },
      {
        xml: 'when-needed',
        pauseMs: 0,
        report,
      },
    );
    expect(client.downloadXml).not.toHaveBeenCalled();
    expect(lines.map((l) => [l.stage, l.level])).toEqual([
      ['detail', 'warn'],
      ['xml', 'info'],
    ]);
  });

  it('HĐ thay thế: gắn gốc, báo gốc chuyển 4 và tải lại XML gốc', async () => {
    const current = invoice({ taxInvoiceStatus: 2 });
    const { service, client, store, lines, report } = setup(current);
    await service.syncOne(
      current,
      { token: 't' },
      {
        xml: 'always',
        pauseMs: 0,
        report,
      },
    );
    expect(store.linkOriginal).toHaveBeenCalledWith('inv1', { shdgoc: 90 });
    expect(client.downloadXml).toHaveBeenCalledTimes(2);
    const related = lines.find((l) => l.stage === 'related');
    expect(related).toMatchObject({ level: 'success' });
    expect(related?.message).toContain('thay thế');
    expect(related?.message).toContain('trạng thái 4');
  });

  it('Cổng không trả HĐ gốc: lấy từ câu trong dòng hàng', async () => {
    mockItemText =
      'Hóa đơn thay thế cho hóa đơn điện tử mẫu 1 ký hiệu C26TGA số 1739';
    const current = invoice({ taxInvoiceStatus: 2 });
    const { service, client, store } = setup(current);
    client.fetchRelative.mockResolvedValueOnce(null as any);
    await service.syncOne(
      current,
      { token: 't' },
      { xml: 'always', pauseMs: 0 },
    );
    mockItemText = undefined;
    expect(store.linkOriginal).toHaveBeenCalledWith('inv1', {
      shdgoc: '1739',
      khhdgoc: 'C26TGA',
      nbmst: '0101',
    });
  });

  it('HĐ điều chỉnh không tìm thấy gốc: báo cảnh báo', async () => {
    const current = invoice({ taxInvoiceStatus: 3 });
    const { service, store, lines, report } = setup(current);
    store.linkOriginal.mockResolvedValueOnce(null as any);
    await service.syncOne(
      current,
      { token: 't' },
      {
        xml: 'always',
        pauseMs: 0,
        report,
      },
    );
    const related = lines.find((l) => l.stage === 'related');
    expect(related).toMatchObject({ level: 'warn' });
    expect(related?.message).toContain('chưa có HĐ gốc');
  });

  it('không truyền report vẫn chạy bình thường', async () => {
    const { service, store } = setup();
    await service.syncOne(
      invoice(),
      { token: 't' },
      {
        xml: 'always',
        pauseMs: 0,
      },
    );
    expect(store.setXmlKey).toHaveBeenCalled();
  });
});
