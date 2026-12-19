import { Invoice } from '../entities/invoice.entity';
import { InvoiceItem } from '../entities/invoice-item.entity';
import {
  toInvoiceEntityFields,
  toInvoiceItemResponse,
  toInvoiceResponse,
} from './invoice.mapper';

describe('Invoice mapper', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');
  const entity = {
    id: 'id-1',
    extraData: {},
    branchId: null,
    invoiceNo: 'sample',
    invoiceNoNormalized: null,
    serialNo: 'sample',
    invoiceDate: 'sample',
    direction: 'sample',
    status: 'sample',
    sellerName: 'sample',
    sellerTaxCode: 'sample',
    buyerName: 'sample',
    buyerTaxCode: 'sample',
    sellerAddress: null,
    buyerAddress: null,
    description: 'sample',
    invoiceType: 'sample',
    invoiceCategory: 'sample',
    preVatAmount: '12.50',
    vatRate: '12.50',
    vatAmount: '12.50',
    discountAmount: '12.50',
    totalAmount: '12.50',
    notes: 'sample',
    branchIds: ['branch-1'],
    categoryId: 'category-1',
    isValid: true,
    postingStatus: 'UNPOSTED',
    pdfFileKey: 'pdf/key.pdf',
    xmlFileKey: 'xml/key.xml',
    pdfSource: 'provider_original',
    pdfError: null,
    providerCode: 'MISA',
    lookupUrl: 'https://www.meinvoice.vn/tra-cuu',
    lookupCode: 'ABC123',
    effectiveData: { isAdjusted: false },
    isDeleted: false,
    createdAt,
    updatedAt: createdAt,
  } as unknown as Invoice;

  it('maps the entity to the response DTO without isDeleted', () => {
    const branches = new Map([
      ['branch-1', { id: 'branch-1', code: 'PQ', name: 'Phổ Quang' }],
    ]);
    expect(toInvoiceResponse(entity, undefined, branches)).toEqual({
      id: 'id-1',
      extraData: {},
      invoiceNo: 'sample',
      serialNo: 'sample',
      invoiceDate: 'sample',
      direction: 'sample',
      status: 'sample',
      sellerName: 'sample',
      sellerTaxCode: 'sample',
      buyerName: 'sample',
      buyerTaxCode: 'sample',
      description: 'sample',
      invoiceType: 'sample',
      invoiceCategory: 'sample',
      preVatAmount: 12.5,
      vatRate: 12.5,
      vatAmount: 12.5,
      discountAmount: 12.5,
      grossAmount: 25,
      isCounted: true,
      totalAmount: 12.5,
      notes: 'sample',
      branchIds: ['branch-1'],
      branches: [{ id: 'branch-1', code: 'PQ', name: 'Phổ Quang' }],
      categoryId: 'category-1',
      isValid: true,
      postingStatus: 'UNPOSTED',
      pdfFileKey: 'pdf/key.pdf',
      xmlFileKey: 'xml/key.xml',
      pdfSource: 'provider_original',
      pdfError: undefined,
      providerCode: 'MISA',
      lookupUrl: 'https://www.meinvoice.vn/tra-cuu',
      lookupCode: 'ABC123',
      effectiveData: { isAdjusted: false },
      createdAt,
      updatedAt: createdAt,
    });
  });

  it('converts DTO input to entity fields', () => {
    expect(
      toInvoiceEntityFields({
        invoiceNo: 'sample',
        serialNo: 'sample',
        invoiceDate: 'sample',
        direction: 'sample',
        status: 'sample',
        sellerName: 'sample',
        sellerTaxCode: 'sample',
        buyerName: 'sample',
        buyerTaxCode: 'sample',
        description: 'sample',
        invoiceType: 'sample',
        invoiceCategory: 'sample',
        preVatAmount: 12.5,
        vatRate: 12.5,
        vatAmount: 12.5,
        discountAmount: 12.5,
        totalAmount: 12.5,
        notes: 'sample',
      }),
    ).toEqual({
      invoiceNo: 'sample',
      serialNo: 'sample',
      invoiceDate: 'sample',
      direction: 'sample',
      status: 'sample',
      sellerName: 'sample',
      sellerTaxCode: 'sample',
      buyerName: 'sample',
      buyerTaxCode: 'sample',
      description: 'sample',
      invoiceType: 'sample',
      invoiceCategory: 'sample',
      preVatAmount: '12.5',
      vatRate: '12.5',
      vatAmount: '12.5',
      discountAmount: '12.5',
      totalAmount: '12.5',
      notes: 'sample',
    });
  });

  it('keeps only the keys that were provided', () => {
    expect(toInvoiceEntityFields({})).toEqual({});
  });
});

describe('toInvoiceItemResponse', () => {
  const item = (lineNo: number | null) =>
    ({ id: 'i1', lineNo, preVatAmount: '10.00' }) as unknown as InvoiceItem;

  it('trả số thứ tự dòng, dòng cũ chưa có thì bỏ trống', () => {
    expect(toInvoiceItemResponse(item(3)).lineNo).toBe(3);
    expect(toInvoiceItemResponse(item(null)).lineNo).toBeUndefined();
  });

  const legacy = (extra: object) =>
    ({
      id: 'i1',
      quantity: '2',
      unitPrice: '500',
      preVatAmount: '1000',
      vatRate: '0.08',
      vatAmount: '0',
      discountAmount: '0',
      totalAmount: '0',
      ...extra,
    }) as unknown as InvoiceItem;

  it('dòng cũ thiếu tiền thuế: tính khi đọc và đánh dấu', () => {
    expect(toInvoiceItemResponse(legacy({ extraData: {} }))).toMatchObject({
      vatAmount: 80,
      totalAmount: 1080,
      computedFields: ['vatAmount', 'totalAmount'],
    });
  });

  it('dòng đã biết nguồn: trả nguyên số đang lưu, không tính lại', () => {
    const extraData = {
      computedFields: ['totalAmount'],
      lineKind: 'DISCOUNT',
      vatRateLabel: 'KCT',
    };
    expect(toInvoiceItemResponse(legacy({ extraData }))).toMatchObject({
      vatAmount: 0,
      totalAmount: 0,
      ...extraData,
    });
  });
});

describe('toInvoiceResponse: dòng chiết khấu cũ chưa có loại dòng', () => {
  const line = (id: string, description: string, preVatAmount: string) =>
    ({
      id,
      description,
      preVatAmount,
      extraData: {},
    }) as unknown as InvoiceItem;
  const lines = [
    line('goods', 'Lốp xe', '1000'),
    line('discount', 'Chiết khấu thương mại', '100'),
  ];
  const kindsOf = (preVatAmount: string) =>
    toInvoiceResponse(
      { id: 'inv', preVatAmount } as unknown as Invoice,
      lines,
    ).items?.map(({ lineKind, preVatAmount: amount }) => [lineKind, amount]);

  it('trừ dòng chiết khấu mới khớp đầu hóa đơn: đánh dấu, giữ số dương đang lưu', () => {
    expect(kindsOf('900')).toEqual([
      [undefined, 1000],
      ['DISCOUNT', 100],
    ]);
  });

  it('tổng dòng đã khớp đầu hóa đơn: không đánh dấu', () => {
    expect(kindsOf('1100')).toEqual([
      [undefined, 1000],
      [undefined, 100],
    ]);
  });
});
