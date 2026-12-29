import { BadRequestException } from '@nestjs/common';
import { FindOperator } from 'typeorm';
import {
  EinvoiceDraftStatus,
  SinvoiceApiError,
  type SinvoiceClient,
  type SinvoiceInvoicePayload,
  type SinvoiceLookupItem,
} from '@/v2/core/engines/sinvoice';
import { GarageCustomer } from '@/v2/modules/customers-garage/entities/garage-customer.entity';
import { EinvoiceDraftFinance } from '@/v2/modules/einvoice-drafts-finance/entities/einvoice-draft-finance.entity';
import { EinvoiceDraftsFinanceService } from '@/v2/modules/einvoice-drafts-finance/services/einvoice-drafts-finance.service';
import { EinvoiceBuyerRole } from '../entities/case-einvoice.enums';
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
  findInvoiceId: jest.Mock;
}

/**
 * DB giả cho phiếu, dòng thực làm, dòng hóa đơn, khách và nháp; client Viettel giả. Chạy service, helper,
 * engine dựng payload thật. Tài khoản lấy qua env `SINVOICE_*` (không đọc `sinvoice_configs`).
 */
function setup(opts: { header?: Row; actual?: Row[]; invoice?: Row[] } = {}) {
  const header: Row = {
    id: 'c1',
    caseCode: 'GR-PDV-0123',
    origin: 'NATIVE',
    licensePlate: '51A-12345',
    customerId: 'k1',
    customerName: 'Nguyễn Văn A',
    voucherCustomerName: null,
    customerPhone: '0909',
    customerIdentityNumber: '079123456789',
    payerName: 'Bảo hiểm PVI',
    insurerTaxCode: '0100110768',
    insurerAddress: 'Hà Nội',
    totalAmountWithTax: '4320000.00',
    vatAmount: '320000.00',
    customerReceivableAmount: '540000.00',
    insurerReceivableAmount: '3780000.00',
    status: 'COMPLETED',
    separateInvoiceLines: false,
    quoteDetail: {
      wantsInvoice: true,
      isInsuranceVehicle: true,
      goodsTotalAmount: 4_000_000,
      deductibleAmount: 500_000,
      afterPenaltyAmount: 3_500_000,
    },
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
        amountBeforeTax: '1000000.00',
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
        taxRate: '8.00',
        amountBeforeTax: '3000000.00',
        amountWithTax: '3240000.00',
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
    e === EinvoiceDraftFinance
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
    findInvoiceId: jest.fn(
      (): Promise<string | null> => Promise.resolve('1037317291'),
    ),
  };
  class TestDrafts extends EinvoiceDraftsFinanceService {
    protected clientFor() {
      return client as unknown as SinvoiceClient;
    }
  }
  const service = new CaseEinvoiceDraftService(
    cases,
    new TestDrafts(dataSource as never),
  );
  return { service, db, client, cases, header };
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
      totalAmountWithTax: 3_780_000,
      supplierTaxCode: '0100109106-899',
    });
    expect(r.draft.transactionUuid).toMatch(/^GR-PDV-0123-BH1-/);
    const p = sentPayload(client);
    expect(p.buyerInfo).toMatchObject({
      buyerLegalName: 'Bảo hiểm PVI',
      buyerTaxCode: '0100110768',
    });
    expect(p.itemInfo.map((i) => [i.selection, i.itemName])).toEqual([
      [2, 'Sửa chữa xe 51A-12345, Quyết toán GR-PDV-0123'],
      [1, 'Sơn cản'],
      [1, 'Đèn pha'],
      [3, expect.stringContaining('GIẢM PHẦN KHÁCH HÀNG THANH TOÁN')],
    ]);
    expect(p.summarizeInfo.totalAmountWithTax).toBe(3_780_000);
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
    expect(p.summarizeInfo.totalAmountWithTax).toBe(540_000);
    expect(p.itemInfo).toHaveLength(1);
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

  it('phiếu ERP có hạng mục thiếu thuế suất: list trả lý do, tạo nháp 400, không gọi Viettel', async () => {
    const { service, client, db } = setup();
    db.actual[1].taxRate = null;
    const { extraData } = await service.list(undefined, 'c1');
    expect(extraData.proposals.map((p) => p.error)).toEqual([
      expect.stringContaining('chưa có thuế suất: Đèn pha'),
      expect.stringContaining('chưa có thuế suất: Đèn pha'),
    ]);
    await expect(
      service.create(undefined, 'c1', EinvoiceBuyerRole.INSURER, 'u1'),
    ).rejects.toThrow('chưa có thuế suất: Đèn pha');
    expect(client.createDraft).not.toHaveBeenCalled();
    expect(db.drafts).toHaveLength(0);
  });

  it('list: bên thiếu dữ liệu trả lý do, bên kia vẫn có nội dung', async () => {
    const { service } = setup({ header: { insurerAddress: null } });
    const { extraData } = await service.list(undefined, 'c1');
    expect(extraData.proposals[0].error).toBeNull();
    expect(extraData.proposals[1]).toMatchObject({
      summary: null,
      error: expect.stringContaining('phải có địa chỉ'),
    });
  });

  it('xe bảo hiểm tắt tính thuế: 400, list trả lý do chặn', async () => {
    const { service, client } = setup({
      header: {
        quoteDetail: {
          wantsInvoice: true,
          isInsuranceVehicle: true,
          insuranceSplitWithTax: false,
        },
      },
    });
    await expect(
      service.create(undefined, 'c1', INSURER, 'u1'),
    ).rejects.toThrow('Tính thuế phần BH/khách trả');
    expect(client.createDraft).not.toHaveBeenCalled();
    const { extraData } = await service.list(undefined, 'c1');
    expect(extraData.availableRoles).toEqual([]);
    expect(extraData.blockedReason).toContain('Hãy bật lên');
  });

  it('phiếu chưa kết thúc: vẫn tạo được nháp', async () => {
    const { service, client } = setup({ header: { status: 'IN_PROGRESS' } });
    const { created } = await service.create(undefined, 'c1', CUSTOMER, 'u1');
    expect(created).toBe(true);
    expect(client.createDraft).toHaveBeenCalledTimes(1);
  });

  it('phiếu đã hủy: 400, không ghi gì', async () => {
    const { service, db, client } = setup({
      header: { status: 'CANCELLED' },
    });
    await expect(
      service.create(undefined, 'c1', CUSTOMER, 'u1'),
    ).rejects.toThrow('đã hủy');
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
          amountBeforeTax: '4000000.00',
          amountWithTax: '4320000.00',
        },
      ],
    });
    await service.create(undefined, 'c1', CUSTOMER, 'u1');
    const p = sentPayload(client);
    expect(p.itemInfo).toHaveLength(2);
    expect(p.itemInfo[1]).toMatchObject({
      itemName: 'Sửa chữa thân vỏ',
      itemTotalAmountWithoutTax: 4_000_000,
    });
    expect(p.summarizeInfo.totalAmountWithTax).toBe(4_320_000);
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
    expect(list.items[0].summary).toMatchObject({
      buyerName: 'Nguyễn Văn A',
      totalAmountWithTax: 540_000,
    });
    expect(list.extraData.proposals).toEqual([
      expect.objectContaining({ buyerRole: CUSTOMER, caseAmount: 540_000 }),
      {
        buyerRole: INSURER,
        caseAmount: 3_780_000,
        error: null,
        summary: {
          buyerName: 'Bảo hiểm PVI',
          buyerTaxCode: '0100110768',
          buyerAddress: 'Hà Nội',
          lineCount: 2,
          deductionAmount: 500_000,
          amountBeforeTax: 3_500_000,
          taxAmount: 280_000,
          totalAmountWithTax: 3_780_000,
        },
      },
    ]);
    await expect(service.pdf(undefined, 'c1', 'khong-co')).rejects.toThrow(
      'Không tìm thấy',
    );
  });

  describe('link mở thẳng nháp (editUrl)', () => {
    const EDIT_URL =
      'https://vinvoice.viettel.vn/invoice-management/1037317291/invoice-draft-update';
    const stillDraft = [
      {
        supplierTaxCode: 'x',
        invoiceNo: 'C26TBV',
        reservationCode: null,
        issueDate: 1,
        status: 'Hóa đơn gốc nháp',
      },
    ];

    it('tạo nháp xong lưu id SInvoice, list trả link sửa', async () => {
      const { service, db, client } = setup();
      const { draft } = await service.create(undefined, 'c1', INSURER, 'u1');
      expect(draft.editUrl).toBe(EDIT_URL);
      expect(client.findInvoiceId).toHaveBeenCalledWith({
        transactionUuid: draft.transactionUuid,
        date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        invoiceSeries: 'C26TBV',
      });
      expect(db.drafts[0].extraData).toEqual({
        sinvoiceInvoiceId: '1037317291',
      });
      const [item] = (await service.list(undefined, 'c1')).items;
      expect(item.editUrl).toBe(EDIT_URL);
      expect(item.portalUrl).toContain('/invoice-management/invoice-draft?');
    });

    it('tra id lỗi: nháp vẫn SENT; kiểm tra trạng thái thì tra lại, có rồi thì thôi', async () => {
      const { service, client } = setup();
      client.findInvoiceId.mockRejectedValueOnce(
        new SinvoiceApiError('timeout', null, null, true),
      );
      const { draft } = await service.create(undefined, 'c1', INSURER, 'u1');
      expect(draft).toMatchObject({ status: 'SENT', editUrl: null });
      expect(client.searchByTransactionUuid).not.toHaveBeenCalled();

      client.searchByTransactionUuid.mockResolvedValue(stillDraft);
      for (let i = 0; i < 2; i++)
        expect((await service.refresh(undefined, 'c1', draft.id)).editUrl).toBe(
          EDIT_URL,
        );
      expect(client.findInvoiceId).toHaveBeenCalledTimes(2);
    });

    it('nháp đã phát hành hoặc đã xóa: không còn link sửa', async () => {
      const { service, client } = setup();
      const a = await service.create(undefined, 'c1', CUSTOMER, 'u1');
      client.searchByTransactionUuid.mockResolvedValueOnce([
        { ...stillDraft[0], invoiceNo: 'C26TBV12', status: 'Hóa đơn gốc' },
      ]);
      expect(await service.refresh(undefined, 'c1', a.draft.id)).toMatchObject({
        status: 'ISSUED',
        editUrl: null,
      });
      const b = await service.create(undefined, 'c1', INSURER, 'u1');
      expect(await service.refresh(undefined, 'c1', b.draft.id)).toMatchObject({
        status: 'FAILED',
        editUrl: null,
      });
    });
  });

  describe('cập nhật nháp (replace)', () => {
    const found = (status: string, invoiceNo = 'C26TBV') => [
      {
        supplierTaxCode: 'x',
        invoiceNo,
        reservationCode: null,
        issueDate: 1797826257000,
        status,
      },
    ];

    it('list báo phiếu đã đổi so với nháp, kèm link SInvoice đã lọc', async () => {
      const { service, header } = setup();
      await service.create(undefined, 'c1', INSURER, 'u1');
      const before = (await service.list(undefined, 'c1')).items[0];
      expect(before.hasChanges).toBe(false);
      expect(before.portalUrl).toContain('buyerTaxCode.equals=0100110768');
      header.insurerAddress = 'Đà Nẵng';
      expect((await service.list(undefined, 'c1')).items[0].hasChanges).toBe(
        true,
      );
      header.insurerAddress = null;
      expect(
        (await service.list(undefined, 'c1')).items[0].hasChanges,
      ).toBeNull();
    });

    it('nháp cũ đã xóa: FAILED, tạo nháp mới theo phiếu hiện tại', async () => {
      const { service, db, client, header } = setup();
      const old = await service.create(undefined, 'c1', INSURER, 'u1');
      header.insurerAddress = 'Đà Nẵng';
      const r = await service.replace(undefined, 'c1', old.draft.id, 'u1');
      expect(client.searchByTransactionUuid).toHaveBeenCalledWith(
        old.draft.transactionUuid,
      );
      expect(r).toMatchObject({
        created: true,
        draft: { attempt: 2, status: 'SENT', buyerRole: INSURER },
      });
      expect(db.drafts.map((d) => d.status)).toEqual(['FAILED', 'SENT']);
      expect(client.createDraft.mock.calls[1][0].buyerInfo).toMatchObject({
        buyerAddressLine: 'Đà Nẵng',
      });
      // Bấm lần hai với nháp cũ: trả nháp mới, không gửi thêm.
      const again = await service.replace(undefined, 'c1', old.draft.id, 'u1');
      expect(again).toMatchObject({ created: false, draft: { attempt: 2 } });
      expect(client.createDraft).toHaveBeenCalledTimes(2);
    });

    it('nháp cũ còn trên SInvoice: 409, không tạo mới', async () => {
      const { service, db, client } = setup();
      const old = await service.create(undefined, 'c1', INSURER, 'u1');
      client.searchByTransactionUuid.mockResolvedValueOnce(
        found('Hóa đơn gốc nháp'),
      );
      await expect(
        service.replace(undefined, 'c1', old.draft.id, 'u1'),
      ).rejects.toThrow('vẫn còn trên SInvoice');
      expect(db.drafts.map((d) => d.status)).toEqual(['SENT']);
      expect(client.createDraft).toHaveBeenCalledTimes(1);
    });

    it('đã phát hành: lưu số hóa đơn, 409, không tạo mới', async () => {
      const { service, db, client } = setup();
      const old = await service.create(undefined, 'c1', INSURER, 'u1');
      client.searchByTransactionUuid.mockResolvedValueOnce(
        found('Hóa đơn gốc', 'C26TBV00012'),
      );
      await expect(
        service.replace(undefined, 'c1', old.draft.id, 'u1'),
      ).rejects.toThrow('C26TBV00012');
      expect(db.drafts).toEqual([
        expect.objectContaining({
          status: 'ISSUED',
          invoiceNo: 'C26TBV00012',
        }),
      ]);
      expect(client.createDraft).toHaveBeenCalledTimes(1);
    });

    it('phiếu thiếu dữ liệu, nháp đang gửi: báo lỗi, chưa tra Viettel', async () => {
      const { service, db, client, header } = setup();
      const old = await service.create(undefined, 'c1', INSURER, 'u1');
      header.insurerAddress = null;
      await expect(
        service.replace(undefined, 'c1', old.draft.id, 'u1'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(db.drafts[0].status).toBe('SENT');
      header.insurerAddress = 'Hà Nội';
      db.drafts[0].status = 'PENDING';
      await expect(
        service.replace(undefined, 'c1', old.draft.id, 'u1'),
      ).rejects.toThrow('đang được gửi');
      expect(client.searchByTransactionUuid).not.toHaveBeenCalled();
    });

    it('đổi tài khoản SInvoice: không hiểu nhầm nháp cũ đã xóa', async () => {
      const { service, db, client } = setup();
      const old = await service.create(undefined, 'c1', INSURER, 'u1');
      process.env.SINVOICE_SUPPLIER_TAX_CODE = '0100109106-509';
      for (const run of [
        () => service.replace(undefined, 'c1', old.draft.id, 'u1'),
        () => service.refresh(undefined, 'c1', old.draft.id),
      ])
        await expect(run()).rejects.toThrow('khác tài khoản SInvoice');
      expect(db.drafts[0].status).toBe('SENT');
      expect(client.searchByTransactionUuid).not.toHaveBeenCalled();
    });
  });
});
