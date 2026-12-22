import { ParsedVietnamInvoice } from '@/v2/core/engines/einvoice-gdt';

import { mapXmlInvoice, mapXmlItems } from './xml-payload.mapper';

const parsed = (
  overrides: Partial<ParsedVietnamInvoice> = {},
): ParsedVietnamInvoice => ({
  invoiceNo: '00001234',
  serialNo: '1C26TAA',
  invoiceDate: '2026-12-10',
  sellerName: 'Công ty A',
  sellerTaxCode: '0101234567',
  sellerAddress: 'Hà Nội',
  sellerBank: null,
  buyerName: 'Công ty B',
  buyerPersonalName: null,
  buyerCccd: null,
  buyerTaxCode: '0309876543',
  buyerAddress: 'TP HCM',
  description: 'Dầu nhớt',
  preVatAmount: 1000,
  vatRate: 8,
  vatAmount: 80,
  discountAmount: 0,
  totalAmount: 1080,
  lookupCode: null,
  providerLink: null,
  rawSource: 'TT78',
  items: [
    {
      itemCode: 'DN01',
      description: 'Dầu nhớt',
      unit: 'CHAI',
      quantity: 2,
      unitPrice: 500,
      preVatAmount: 1000,
      vatRate: 8,
      vatAmount: 80,
      discountAmount: 0,
      totalAmount: 1080,
    },
  ],
  ...overrides,
});

describe('mapXmlInvoice', () => {
  it('maps header, key and items for a standard invoice', () => {
    const result = mapXmlInvoice(parsed(), 'IN');

    expect(result.key).toEqual({
      invoiceNoNormalized: '1234',
      serialNo: '1C26TAA',
      sellerTaxCode: '0101234567',
      buyerTaxCode: '0309876543',
      invoiceDate: '2026-12-10',
      direction: 'IN',
    });
    expect(result.header).toMatchObject({
      invoiceNo: '00001234',
      invoiceNoNormalized: '1234',
      direction: 'IN',
      status: 'CONFIRMED',
      taxInvoiceStatus: 1,
      preVatAmount: '1000',
      vatRate: '8',
      totalAmount: '1080',
      relatedInvoiceNo: null,
      source: 'XML',
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      lineNo: 1,
      itemCode: 'PT-DN01',
      quantity: 2,
      preVatAmount: 1000,
    });
  });

  it('marks replacement invoices and keeps the original reference', () => {
    const result = mapXmlInvoice(
      parsed({
        relatedNote: 'Hóa đơn thay thế cho hóa đơn số 99',
        relatedInvoiceNo: '99',
        relatedSerialNo: '1C26TAA',
      }),
      'OUT',
    );

    expect(result.header.taxInvoiceStatus).toBe(2);
    expect(result.header.notes).toBe('Hóa đơn thay thế cho hóa đơn số 99');
    expect(result.relatedInvoiceNo).toBe('99');
    expect(result.relatedSerialNo).toBe('1C26TAA');
  });

  it('marks adjustment invoices and handles a missing VAT rate', () => {
    const result = mapXmlInvoice(
      parsed({ rawSource: 'TT78_ADJUST', vatRate: null, items: [] }),
      'IN',
    );

    expect(result.header.taxInvoiceStatus).toBe(3);
    expect(result.header.vatRate).toBeNull();
    expect(result.items).toEqual([]);
  });
});

describe('mapXmlItems', () => {
  it('reuses a known item code when the XML line has none', () => {
    const items = mapXmlItems(
      parsed({
        items: [
          {
            itemCode: null,
            description: 'Dầu nhớt ',
            unit: null,
            quantity: null,
            unitPrice: null,
            preVatAmount: 100,
            vatRate: null,
            vatAmount: 0,
            discountAmount: 0,
            totalAmount: 100,
          },
        ],
      }),
      'IN',
      new Map([['Dầu nhớt', 'DN01']]),
    );

    expect(items[0].itemCode).toBe('PT-DN01');
  });
});
