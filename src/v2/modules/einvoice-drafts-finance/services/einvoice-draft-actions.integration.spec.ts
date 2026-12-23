import { FindOperator } from 'typeorm';
import {
  EinvoiceDraftStatus,
  SinvoiceApiError,
  type EinvoiceDraftSource,
  type SinvoiceClient,
} from '@/v2/core/engines/sinvoice';
import type { ManualEinvoiceDto } from '../dto/manual-einvoice.dto';
import { EinvoiceDraftActionsService } from './einvoice-draft-actions.service';
import { EinvoiceDraftsFinanceService } from './einvoice-drafts-finance.service';

type Row = Record<string, any>;
const DOC = '3f2b8c1a-0000-4000-8000-000000000001';

const input = (over: Partial<ManualEinvoiceDto> = {}): ManualEinvoiceDto => ({
  buyer: { name: 'Công ty A', taxCode: '0100110768', address: 'Hà Nội' },
  lines: [
    { itemName: 'Tư vấn', quantity: 2, unitPrice: 500_000, taxRate: 8 },
    { itemName: 'Sách', quantity: 1, unitPrice: 100_000, taxRate: null },
  ],
  note: 'Theo hợp đồng 12',
  ...over,
});

const matches = (r: Row, where: Row) =>
  Object.entries(where).every(([k, v]) =>
    v instanceof FindOperator ? r[k] !== v.value : r[k] === v,
  );

/** Bảng nháp giả và client Viettel giả; service, nguồn nhập tay và engine dựng payload là thật. */
function setup() {
  const rows: Row[] = [];
  let seq = 0;
  const save = (row: Row) => {
    const saved = {
      ...row,
      id: row.id ?? `d${++seq}`,
      createdAt: row.createdAt ?? new Date(Date.now() + seq),
    };
    const i = rows.findIndex((r) => r.id === saved.id);
    if (i >= 0) rows[i] = saved;
    else rows.push(saved);
    return Promise.resolve(saved);
  };
  const find = (where: Row) =>
    rows
      .filter((r) => matches(r, where))
      .sort((a, b) => b.createdAt - a.createdAt);
  const m = {
    query: jest.fn(() => Promise.resolve([])),
    findOne: jest.fn((_e: unknown, o: { where: Row }) =>
      Promise.resolve(find(o.where)[0] ?? null),
    ),
    count: jest.fn((_e: unknown, o: { where: Row }) =>
      Promise.resolve(find(o.where).length),
    ),
    create: jest.fn((_e: unknown, v: Row) => ({ ...v })),
    save: jest.fn(save),
  };
  const dataSource = {
    manager: m,
    transaction: jest.fn((cb: (x: typeof m) => unknown) => cb(m)),
    getRepository: jest.fn(() => ({ save })),
  };
  const client = {
    createDraft: jest.fn((_p: Row) => Promise.resolve({ result: {} })),
    previewDraft: jest.fn(() =>
      Promise.resolve({ fileName: 'a.pdf', base64: 'JVBE' }),
    ),
    searchByTransactionUuid: jest.fn((): Promise<Row[]> => Promise.resolve([])),
    findInvoiceId: jest.fn(() => Promise.resolve('99')),
  };
  class TestDrafts extends EinvoiceDraftsFinanceService {
    protected clientFor() {
      return client as unknown as SinvoiceClient;
    }
  }
  const drafts = new TestDrafts(dataSource as never);
  const repo = {
    findOne: jest.fn((o: { where: Row }) =>
      Promise.resolve(find(o.where)[0] ?? null),
    ),
  };
  const service = new EinvoiceDraftActionsService(repo as never, drafts);
  return { service, drafts, rows, client, m };
}

describe('EinvoiceDraftActionsService (integration)', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = {
      ...env,
      SINVOICE_SUPPLIER_TAX_CODE: '0100109106-899',
      SINVOICE_APP_KID: 'T',
      SINVOICE_API_KEY: 'K',
      SINVOICE_TEMPLATE_CODE: '1/001',
      SINVOICE_INVOICE_SERIES: 'C26TBV',
    };
  });
  afterAll(() => {
    process.env = env;
  });

  it('tạo nháp nhập tay: đúng tiền, lưu nội dung và chi nhánh, khóa theo mã form', async () => {
    const { service, rows, client, m } = setup();
    const r = await service.createManual(
      'b1',
      { documentId: DOC, ...input() },
      'u1',
    );
    expect(r.created).toBe(true);
    expect(r.draft).toMatchObject({
      status: EinvoiceDraftStatus.SENT,
      totalAmountWithTax: 1_180_000,
      editUrl: expect.stringContaining('/99/'),
    });
    expect(r.draft.transactionUuid).toMatch(/^HDN-\d{6}-3F2B8C-KH1-/);
    expect(m.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_xact_lock'),
      [`einvoice-draft:${DOC}`],
    );
    expect(rows[0]).toMatchObject({
      documentType: 'MANUAL',
      documentId: DOC,
      branchId: 'b1',
      buyerName: 'Công ty A',
      extraData: { manualInput: input(), sinvoiceInvoiceId: '99' },
    });
    expect(client.createDraft.mock.calls[0][0].buyerInfo).toMatchObject({
      buyerLegalName: 'Công ty A',
      buyerTaxCode: '0100110768',
    });
  });

  it('gửi lại cùng mã form: trả nháp cũ, không gọi Viettel lần hai', async () => {
    const { service, client } = setup();
    const dto = { documentId: DOC, ...input() };
    const first = await service.createManual('b1', dto, 'u1');
    const again = await service.createManual('b1', dto, 'u1');
    expect(again.created).toBe(false);
    expect(again.draft.id).toBe(first.draft.id);
    expect(client.createDraft).toHaveBeenCalledTimes(1);
  });

  it('Viettel từ chối: sửa nội dung rồi gửi lại cùng mã form thì tạo lần thử 2', async () => {
    const { service, client, rows } = setup();
    client.createDraft.mockRejectedValueOnce(
      new SinvoiceApiError('Sai MST', null, 400),
    );
    await expect(
      service.createManual('b1', { documentId: DOC, ...input() }, 'u1'),
    ).rejects.toThrow('Sai MST');
    const fixed = input({ note: 'Đã sửa' });
    const r = await service.createManual(
      'b1',
      { documentId: DOC, ...fixed },
      'u1',
    );
    expect(r.draft.attempt).toBe(2);
    expect(rows[1].extraData.manualInput).toEqual(fixed);
    expect(rows[1].documentCode).toBe(rows[0].documentCode);
  });

  it('chi nhánh khác không thao tác được nháp nhập tay', async () => {
    const { service, client } = setup();
    const { draft } = await service.createManual(
      'b1',
      { documentId: DOC, ...input() },
      'u1',
    );
    await expect(service.pdf('b2', draft.id)).rejects.toThrow(
      'Không tìm thấy hóa đơn nhập tay',
    );
    await expect(
      service.createManual('b2', { documentId: DOC, ...input() }, 'u1'),
    ).rejects.toThrow('Không tìm thấy hóa đơn nhập tay');
    expect(client.createDraft).toHaveBeenCalledTimes(1);
  });

  it('thay nháp: còn trên SInvoice thì 409, đã xóa thì tạo nháp theo nội dung mới', async () => {
    const { service, client, rows } = setup();
    const { draft } = await service.createManual(
      'b1',
      { documentId: DOC, ...input() },
      'u1',
    );
    const next = input({
      lines: [{ itemName: 'Mới', quantity: 1, unitPrice: 1000, taxRate: 10 }],
    });
    client.searchByTransactionUuid.mockResolvedValueOnce([
      { invoiceNo: 'C26TBV', status: 'Hóa đơn nháp' },
    ]);
    await expect(service.replace('b1', draft.id, next, 'u1')).rejects.toThrow(
      'vẫn còn trên SInvoice',
    );
    const r = await service.replace('b1', draft.id, next, 'u1');
    expect(r).toMatchObject({
      created: true,
      draft: { attempt: 2, totalAmountWithTax: 1100 },
    });
    expect(rows.map((x) => x.status)).toEqual(['FAILED', 'SENT']);
  });

  it('nháp của chứng từ khác: gọi nguồn đã đăng ký, không nhận nội dung nhập tay', async () => {
    const { service, drafts, rows } = setup();
    rows.push({
      id: 'g1',
      documentType: 'GARAGE_CASE',
      documentId: 'c1',
      isDeleted: false,
      status: EinvoiceDraftStatus.FAILED,
      createdAt: new Date(),
      requestPayload: null,
      totalAmountWithTax: '0',
    });
    await expect(service.refresh('b1', 'g1')).rejects.toThrow('Chưa hỗ trợ');
    const load = jest.fn(() => Promise.resolve({}));
    drafts.registerSource({
      documentType: 'GARAGE_CASE',
      load,
    } as unknown as EinvoiceDraftSource<unknown>);
    await expect(service.refresh('b1', 'g1')).resolves.toMatchObject({
      id: 'g1',
    });
    expect(load).toHaveBeenCalledWith(
      expect.anything(),
      { branchId: 'b1', documentId: 'c1' },
      false,
    );
    await expect(service.replace('b1', 'g1', input(), 'u1')).rejects.toThrow(
      'lấy nội dung từ chứng từ',
    );
  });

  it('xem trước không ghi gì', async () => {
    const { service, rows } = setup();
    await expect(service.previewManual('b1', input())).resolves.toEqual({
      fileName: 'a.pdf',
      base64: 'JVBE',
    });
    expect(rows).toHaveLength(0);
  });
});
