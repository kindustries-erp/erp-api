import { BadRequestException } from '@nestjs/common';
import { FindOperator } from 'typeorm';
import {
  SinvoiceApiError,
  type SinvoiceClient,
  type SinvoiceInvoicePayload,
  type SinvoiceLookupItem,
} from '@/v2/core/engines/sinvoice';
import { GarageCustomer } from '@/v2/modules/customers-garage/entities/garage-customer.entity';
import {
  CaseEinvoiceDraftGarage,
  EinvoiceBuyerRole,
  EinvoiceDraftStatus,
} from '../entities/case-einvoice-draft-garage.entity';
import { CaseInvoiceLineGarage } from '../entities/case-invoice-line-garage.entity';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import type { CaseCommandService } from './case-command.service';
import { CaseEinvoiceDraftService } from './case-einvoice-draft.service';

type Row = Record<string, any>;
const { CUSTOMER, INSURER } = EinvoiceBuyerRole;

const matches = (r: Row, where: Row) =>
  Object.entries(where).every(([k, v]) =>
    v instanceof FindOperator
      ? v.type === 'not'
        ? r[k] !== v.value
        : true
      : r[k] === v,
  );

interface FakeClient {
  createDraft: jest.Mock;
  previewDraft: jest.Mock;
  searchByTransactionUuid: jest.Mock;
}

/**
 * DB giả cho phiếu, dòng thực làm, dòng hóa đơn, khách và nháp; client Viettel giả. Chạy service, helper,
 * engine dựng payload thật. Tài khoản lấy qua env `SINVOICE_*` (không đọc `sinvoice_configs`).
 */
function setup(opts: { header?: Row; actual?: Row[]; invoice?: Row[] } = {}) {
  const header: Row = {
    id: 'c1',
    caseCode: 'GR-PDV-0123',
    licensePlate: '51A-12345',
    customerId: 'k1',
    customerName: 'Nguyễn Văn A',
    voucherCustomerName: null,
    customerPhone: '0909',
    customerIdentityNumber: '079123456789',
    payerName: 'Bảo hiểm PVI',
    insurerTaxCode: '0100110768',
    insurerAddress: 'Hà Nội',
    totalAmountWithTax: '4380000.00',
    customerReceivableAmount: '438000.00',
    insurerReceivableAmount: '3942000.00',
    status: 'COMPLETED',
    separateInvoiceLines: false,
    quoteDetail: { wantsInvoice: true, isInsuranceVehicle: true },
    ...opts.header,
  };
  const db = {
    actual: (opts.actual ?? [
      {
        id: 'a1',
        caseId: 'c1',
        lineNumber: 1,
        productCode: 'DV01',
        productName: 'Sơn cản',
        unitName: 'Lần',
        quantity: '1.0000',
        taxRate: '8.00',
        amountWithTax: '1080000.00',
        externalDeletedAt: null,
        overrides: {},
      },
      {
        id: 'a2',
        caseId: 'c1',
        lineNumber: 2,
        productCode: 'PT01',
        productName: 'Đèn pha',
        unitName: 'Cái',
        quantity: '2.0000',
        taxRate: '10.00',
        amountWithTax: '3300000.00',
        externalDeletedAt: null,
        overrides: {},
      },
      {
        id: 'a3',
        caseId: 'c1',
        lineNumber: 3,
        productName: 'Đã xóa',
        amountWithTax: '999.00',
        externalDeletedAt: null,
        overrides: { _deleted: true },
      },
    ]) as Row[],
    invoice: (opts.invoice ?? []) as Row[],
    drafts: [] as Row[],
    customer: { id: 'k1', name: 'Danh mục', email: 'a@x.vn', code: 'KH01' },
  };
  let seq = 0;
  const table = (e: unknown) =>
    e === CaseEinvoiceDraftGarage
      ? db.drafts
      : e === CaseInvoiceLineGarage
        ? db.invoice
        : e === CaseLineGarage
          ? db.actual
          : null;
  const save = (row: Row) => {
    const saved = {
      ...row,
      id: row.id ?? `d${++seq}`,
      createdAt: row.createdAt ?? new Date(),
    };
    const i = db.drafts.findIndex((d) => d.id === saved.id);
    if (i >= 0) db.drafts[i] = saved;
    else db.drafts.push(saved);
    return Promise.resolve(saved);
  };
  const m = {
    find: jest.fn((e: unknown, o: { where: Row }) =>
      Promise.resolve((table(e) ?? []).filter((r) => matches(r, o.where))),
    ),
    findOne: jest.fn((e: unknown, o: { where: Row }) =>
      Promise.resolve(
        e === GarageCustomer
          ? db.customer
          : ((table(e) ?? []).find((r) => matches(r, o.where)) ?? null),
      ),
    ),
    count: jest.fn((e: unknown, o: { where: Row }) =>
      Promise.resolve(
        (table(e) ?? []).filter((r) => matches(r, o.where)).length,
      ),
    ),
    create: jest.fn((_e: unknown, v: Row) => ({ ...v })),
    save: jest.fn((row: Row) => save(row)),
  };
  const dataSource = {
    manager: m,
    transaction: jest.fn((cb: (x: typeof m) => unknown) => cb(m)),
    getRepository: jest.fn(() => ({ save })),
  };
  const cases = {
    findOwned: jest.fn(() => Promise.resolve(header)),
  } as unknown as CaseCommandService;
  const client: FakeClient = {
    createDraft: jest.fn(() => Promise.resolve({ errorCode: '', result: {} })),
    previewDraft: jest.fn(() =>
      Promise.resolve({ fileName: 'a.pdf', base64: 'JVBE' }),
    ),
    searchByTransactionUuid: jest.fn(
      (): Promise<SinvoiceLookupItem[]> => Promise.resolve([]),
    ),
  };
  class TestService extends CaseEinvoiceDraftService {
    protected clientFor() {
      return client as unknown as SinvoiceClient;
    }
  }
  const service = new TestService(dataSource as never, cases);
  return { service, db, client, cases };
}

const sentPayload = (c: FakeClient): SinvoiceInvoicePayload =>
  c.createDraft.mock.calls[0][0];

describe('CaseEinvoiceDraftService (integration)', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = {
      ...env,
      SINVOICE_SUPPLIER_TAX_CODE: '0100109106-899',
      SINVOICE_APP_KID: 'TEST_VINVOICE',
      SINVOICE_API_KEY: 'K',
      SINVOICE_TEMPLATE_CODE: '1/001',
      SINVOICE_INVOICE_SERIES: 'C26TBV',
    };
  });
  afterAll(() => {
    process.env = env;
  });

  it('tạo nháp bảo hiểm: chia đúng phần BH trả, lưu SENT, khóa phiếu', async () => {
    const { service, db, client, cases } = setup();
    const r = await service.create(undefined, 'c1', INSURER, 'u1');
    expect(cases.findOwned).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      'c1',
      true,
    );
    expect(r.created).toBe(true);
    expect(r.draft).toMatchObject({
      buyerRole: INSURER,
      status: EinvoiceDraftStatus.SENT,
      attempt: 1,
      totalAmountWithTax: 3_942_000,
      supplierTaxCode: '0100109106-899',
    });
    expect(r.draft.transactionUuid).toMatch(/^GR-PDV-0123-BH1-/);
    const p = sentPayload(client);
    expect(p.buyerInfo).toMatchObject({
      buyerLegalName: 'Bảo hiểm PVI',
      buyerTaxCode: '0100110768',
    });
    expect(p.itemInfo.map((i) => i.itemName)).toEqual(['Sơn cản', 'Đèn pha']);
    expect(p.summarizeInfo.totalAmountWithTax).toBe(3_942_000);
    expect(db.drafts[0].requestPayload).toBe(p);
  });

  it('bấm lại: trả nháp cũ, không gọi Viettel lần 2', async () => {
    const { service, client } = setup();
    const first = await service.create(undefined, 'c1', CUSTOMER, 'u1');
    const again = await service.create(undefined, 'c1', CUSTOMER, 'u1');
    expect(again).toEqual({ created: false, draft: first.draft });
    expect(client.createDraft).toHaveBeenCalledTimes(1);
  });

  it('khách: phần khách trả, CCCD và email danh mục', async () => {
    const { service, client } = setup();
    await service.create(undefined, 'c1', CUSTOMER, 'u1');
    const p = sentPayload(client);
    expect(p.summarizeInfo.totalAmountWithTax).toBe(438_000);
    expect(p.buyerInfo).toMatchObject({
      buyerName: 'Nguyễn Văn A',
      buyerIdNo: '079123456789',
      buyerEmail: 'a@x.vn',
    });
  });

  it('Viettel lỗi: lưu FAILED + 400; lần sau tạo lại với lần thử 2, mã mới', async () => {
    const { service, db, client } = setup();
    client.createDraft.mockRejectedValueOnce(
      new SinvoiceApiError(
        'Ký hiệu hóa đơn không tồn tại',
        'INVOICE_SERIAL_NOT_FOUND',
        200,
      ),
    );
    await expect(
      service.create(undefined, 'c1', CUSTOMER, 'u1'),
    ).rejects.toThrow('Ký hiệu hóa đơn không tồn tại');
    expect(db.drafts[0]).toMatchObject({ status: 'FAILED' });
    const r = await service.create(undefined, 'c1', CUSTOMER, 'u1');
    expect(r.draft.attempt).toBe(2);
    expect(r.draft.transactionUuid).not.toBe(db.drafts[0].transactionUuid);
  });

  it('hết thời gian chờ: tra theo mã giao dịch, thấy nháp thì SENT', async () => {
    const { service, client } = setup();
    client.createDraft.mockRejectedValueOnce(
      new SinvoiceApiError('timeout', null, null, true),
    );
    client.searchByTransactionUuid.mockResolvedValueOnce([
      {
        supplierTaxCode: 'x',
        invoiceNo: 'C26TBV',
        reservationCode: null,
        issueDate: 1,
        status: 'Hóa đơn gốc nháp',
      },
    ]);
    const r = await service.create(undefined, 'c1', CUSTOMER, 'u1');
    expect(r.draft.status).toBe(EinvoiceDraftStatus.SENT);
  });

  it('chưa muốn xuất hóa đơn: 400, không ghi gì', async () => {
    const { service, db, client } = setup({
      header: { quoteDetail: { wantsInvoice: false } },
    });
    await expect(
      service.create(undefined, 'c1', CUSTOMER, 'u1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.drafts).toHaveLength(0);
    expect(client.createDraft).not.toHaveBeenCalled();
  });

  it('phiếu chưa kết thúc: 400, không ghi gì', async () => {
    const { service, db, client } = setup({
      header: { status: 'IN_PROGRESS' },
    });
    await expect(
      service.create(undefined, 'c1', CUSTOMER, 'u1'),
    ).rejects.toThrow('đã kết thúc');
    expect(db.drafts).toHaveLength(0);
    expect(client.createDraft).not.toHaveBeenCalled();
  });

  it('bật hạng mục riêng: dùng dòng xuất hóa đơn', async () => {
    const { service, client } = setup({
      header: {
        separateInvoiceLines: true,
        quoteDetail: { wantsInvoice: true, isInsuranceVehicle: false },
      },
      invoice: [
        {
          caseId: 'c1',
          isDeleted: false,
          lineNumber: 1,
          productName: 'Sửa chữa thân vỏ',
          quantity: '1',
          taxRate: '8.00',
          amountWithTax: '4380000.00',
        },
      ],
    });
    await service.create(undefined, 'c1', CUSTOMER, 'u1');
    const p = sentPayload(client);
    expect(p.itemInfo).toHaveLength(1);
    expect(p.itemInfo[0]).toMatchObject({
      itemName: 'Sửa chữa thân vỏ',
      itemTotalAmountWithoutTax: 4_055_556,
    });
    expect(p.summarizeInfo.totalAmountWithTax).toBe(4_380_000);
  });

  it('làm mới: có số hóa đơn thì ISSUED; nháp bị xóa thì FAILED', async () => {
    const { service, client } = setup();
    const { draft } = await service.create(undefined, 'c1', CUSTOMER, 'u1');
    client.searchByTransactionUuid.mockResolvedValueOnce([
      {
        supplierTaxCode: 'x',
        invoiceNo: 'C26TBV00012',
        reservationCode: 'OKM',
        issueDate: 1797826257000,
        status: 'Hóa đơn gốc',
      },
    ]);
    expect(await service.refresh(undefined, 'c1', draft.id)).toMatchObject({
      status: 'ISSUED',
      invoiceNo: 'C26TBV00012',
      reservationCode: 'OKM',
    });

    const second = await service.create(undefined, 'c1', INSURER, 'u1');
    client.searchByTransactionUuid.mockResolvedValueOnce([]);
    expect(
      await service.refresh(undefined, 'c1', second.draft.id),
    ).toMatchObject({
      status: 'FAILED',
      errorMessage: 'Nháp không còn trên SInvoice (đã bị xóa).',
    });
  });

  it('xem nháp dựng PDF từ payload đã lưu; list trả vai trò còn tạo được', async () => {
    const { service, client } = setup();
    const { draft } = await service.create(undefined, 'c1', CUSTOMER, 'u1');
    await expect(service.pdf(undefined, 'c1', draft.id)).resolves.toEqual({
      fileName: 'a.pdf',
      base64: 'JVBE',
    });
    expect(client.previewDraft.mock.calls[0][0]).toBe(sentPayload(client));
    const list = await service.list(undefined, 'c1');
    expect(list.items).toHaveLength(1);
    expect(list.extraData.availableRoles).toEqual([CUSTOMER, INSURER]);
    await expect(service.pdf(undefined, 'c1', 'khong-co')).rejects.toThrow(
      'Không tìm thấy',
    );
  });
});
