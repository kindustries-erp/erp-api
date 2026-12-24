import { Between, IsNull } from 'typeorm';

import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';
import { FinanceInvoiceItem } from '@/v2/modules/invoices-finance/entities/finance-invoice-item.entity';

import { XmlInvoicePayload } from '../helpers/xml-payload.mapper';
import { EinvoiceXmlInvoiceStore } from './einvoice-xml-invoice-store.service';

const payload = (
  overrides: Partial<XmlInvoicePayload> = {},
): XmlInvoicePayload => ({
  key: {
    invoiceNoNormalized: '1234',
    serialNo: 'C26TAA',
    sellerTaxCode: '0101',
    buyerTaxCode: '0202',
    invoiceDate: '2026-03-05',
    direction: 'IN',
  },
  header: {
    invoiceNo: '00001234',
    invoiceNoNormalized: '1234',
    direction: 'IN',
    sellerTaxCode: '0101',
    buyerTaxCode: '0202',
    description: 'Dầu nhớt',
    totalAmount: '1080',
    source: 'XML',
  },
  items: [{ description: 'Dầu nhớt', preVatAmount: 1000, totalAmount: 1080 }],
  relatedInvoiceNo: null,
  relatedSerialNo: null,
  ...overrides,
});

function setup() {
  const repo = {
    create: jest.fn((v) => v),
    save: jest.fn(async (v) => ({ id: 'new-id', ...v })),
  };
  const manager: any = {
    query: jest.fn(async () => []),
    getRepository: jest.fn(() => repo),
    findOne: jest.fn(async () => null),
    find: jest.fn(async () => []),
    update: jest.fn(),
    save: jest.fn(),
    create: jest.fn((_e, v) => v),
  };
  const dataSource: any = {
    manager,
    transaction: jest.fn((cb) => cb(manager)),
  };
  const branches = { resolve: jest.fn(async () => 'branch-1') };
  const mirror = { mirror: jest.fn() };
  const store = new EinvoiceXmlInvoiceStore(
    dataSource,
    branches as any,
    mirror as any,
    { publish: jest.fn() } as any,
  );
  return { store, repo, manager, branches, mirror };
}

describe('EinvoiceXmlInvoiceStore', () => {
  it('findForXml: khóa định danh như luồng Cổng (số chuẩn hóa, ký hiệu, năm, đối tác theo chiều)', async () => {
    const { store, manager } = setup();
    await store.findForXml(payload().key);
    expect(manager.findOne).toHaveBeenCalledWith(FinanceInvoice, {
      where: {
        direction: 'IN',
        invoiceNoNormalized: '1234',
        serialNo: 'C26TAA',
        sellerTaxCode: '0101',
        invoiceDate: Between('2026-01-01', '2026-12-31'),
        isDeleted: false,
      },
    });
  });

  it('findForXml: hóa đơn bán ra so MST người mua, ký hiệu null so IS NULL', async () => {
    const { store, manager } = setup();
    await store.findForXml({
      ...payload().key,
      direction: 'OUT',
      serialNo: null,
    });
    expect(manager.findOne).toHaveBeenCalledWith(FinanceInvoice, {
      where: {
        direction: 'OUT',
        invoiceNoNormalized: '1234',
        serialNo: IsNull(),
        buyerTaxCode: '0202',
        invoiceDate: Between('2026-01-01', '2026-12-31'),
        isDeleted: false,
      },
    });
  });

  it('upsertFromXml: khóa advisory theo hóa đơn trước khi tìm và chèn', async () => {
    const { store, manager } = setup();
    await store.upsertFromXml(payload());
    expect(manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['invoice-identity:IN:1234:C26TAA:0101:2026'],
    );
    expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
      manager.findOne.mock.invocationCallOrder[0],
    );
  });

  it('findForXml: không có số thì bỏ qua', async () => {
    const { store, manager } = setup();
    const none = await store.findForXml({
      ...payload().key,
      invoiceNoNormalized: null,
    });
    expect(none).toBeNull();
    expect(manager.findOne).not.toHaveBeenCalled();
  });

  it('hóa đơn mới: tạo kèm file, chi nhánh, dòng hàng và mirror', async () => {
    const { store, repo, manager, mirror } = setup();
    const res = await store.upsertFromXml(payload(), {
      xmlFileKey: 'x.xml',
      pdfFileKey: 'p.pdf',
    });

    expect(res).toMatchObject({ id: 'new-id', created: true, changed: true });
    expect(repo.save.mock.calls[0][0]).toMatchObject({
      invoiceNo: '00001234',
      source: 'XML',
      xmlFileKey: 'x.xml',
      pdfFileKey: 'p.pdf',
      branchIds: ['branch-1'],
    });
    expect(manager.save).toHaveBeenCalledWith(FinanceInvoiceItem, [
      expect.objectContaining({
        invoiceId: 'new-id',
        preVatAmount: '1000',
        totalAmount: '1080',
      }),
    ]);
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['new-id']);
  });

  it('đã có đủ: không ghi, không mirror', async () => {
    const { store, manager, mirror, branches } = setup();
    manager.findOne.mockResolvedValue({
      id: 'old',
      direction: 'IN',
      xmlFileKey: 'old.xml',
      pdfFileKey: 'old.pdf',
      relatedInvoiceNo: null,
      branchIds: ['b'],
      branchId: 'b',
    });
    manager.find.mockResolvedValue([
      {
        id: 'i1',
        lineNo: 1,
        description: 'Dầu nhớt',
        unitPrice: '1000',
        preVatAmount: '1000',
        vatAmount: '80',
        totalAmount: '1080',
        extraData: { computedFields: [] },
      },
    ]);

    const res = await store.upsertFromXml(payload(), {
      xmlFileKey: 'x.xml',
      pdfFileKey: 'p.pdf',
    });

    expect(res).toMatchObject({ id: 'old', created: false, changed: false });
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
    expect(branches.resolve).not.toHaveBeenCalled();
    expect(mirror.mirror).not.toHaveBeenCalled();
  });

  it('đã có dòng hàng thiếu số: bù từ XML và mirror trong cùng transaction', async () => {
    const { store, manager, mirror } = setup();
    manager.findOne.mockResolvedValue({
      id: 'old',
      direction: 'IN',
      xmlFileKey: 'old.xml',
      branchIds: ['b'],
      branchId: 'b',
    });
    manager.find.mockResolvedValue([
      {
        id: 'i1',
        description: 'Dầu nhớt',
        preVatAmount: '1000',
        vatAmount: '0',
        totalAmount: '0',
        extraData: {},
      },
    ]);
    const res = await store.upsertFromXml(payload());
    expect(res).toMatchObject({
      changed: true,
      filledItems: 1,
      itemsMismatched: false,
    });
    expect(manager.update).toHaveBeenCalledWith(
      FinanceInvoiceItem,
      { id: 'i1' },
      expect.objectContaining({ totalAmount: '1080' }),
    );
    expect(manager.save).not.toHaveBeenCalled();
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['old']);
  });

  it('đã có nhưng thiếu: bổ sung XML, PDF, chi nhánh, HĐ gốc, dòng hàng', async () => {
    const { store, manager, mirror } = setup();
    manager.findOne.mockResolvedValue({
      id: 'old',
      direction: 'IN',
      settlementOrder: null,
      xmlFileKey: null,
      pdfFileKey: null,
      relatedInvoiceNo: null,
      branchIds: [],
      branchId: null,
    });

    const res = await store.upsertFromXml(
      payload({ relatedInvoiceNo: '99', relatedSerialNo: '1C26TAA' }),
      { xmlFileKey: 'x.xml', pdfFileKey: 'p.pdf' },
    );

    expect(res).toMatchObject({ id: 'old', created: false, changed: true });
    expect(manager.update).toHaveBeenCalledWith(
      FinanceInvoice,
      { id: 'old' },
      expect.objectContaining({
        xmlFileKey: 'x.xml',
        pdfFileKey: 'p.pdf',
        relatedInvoiceNo: '99',
        relatedSerialNo: '1C26TAA',
        branchIds: ['branch-1'],
      }),
    );
    expect(manager.save).toHaveBeenCalledWith(
      FinanceInvoiceItem,
      expect.any(Array),
    );
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['old']);
  });
});
