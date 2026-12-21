import {
  allocateToTotal,
  buildSinvoiceDraftPayload,
  toSinvoiceTaxRate,
} from './sinvoice-payload.builder';
import type { SinvoiceBuyerInput, SinvoiceLineInput } from './sinvoice.types';

const creds = {
  templateCode: '1/001',
  invoiceSeries: 'C26TBV',
  invoiceType: '1',
};
const buyer: SinvoiceBuyerInput = {
  buyerName: 'Nguyễn Văn A',
  buyerLegalName: null,
  buyerTaxCode: null,
  buyerAddressLine: '123 Lê Lợi',
  buyerEmail: null,
  buyerPhoneNumber: '0909',
  buyerIdNo: '079123456789',
  buyerCode: null,
};
const line = (o: Partial<SinvoiceLineInput>): SinvoiceLineInput => ({
  itemCode: 'DV01',
  itemName: 'Sơn cản',
  unitName: 'Lần',
  quantity: 1,
  amountBeforeTax: 1_000_000,
  amountWithTax: 1_080_000,
  taxRate: 8,
  ...o,
});

describe('allocateToTotal', () => {
  it('chia theo tỷ lệ, số nguyên đồng, tổng đúng mục tiêu', () => {
    const r = allocateToTotal(
      [
        { weight: 1_080_000, taxRate: 8, quantity: 1 },
        { weight: 3_300_000, taxRate: 10, quantity: 2 },
      ],
      3_000_001,
    );
    expect(r.reduce((s, a) => s + a.amountWithTax, 0)).toBe(3_000_001);
    r.forEach((a) => expect(Number.isInteger(a.amountBeforeTax)).toBe(true));
    // Dòng 2 lớn hơn nhận phần dư làm tròn.
    expect(r[0].amountWithTax).toBe(
      Math.round((1_080_000 * 3_000_001) / 4_380_000),
    );
    expect(r[0].amountBeforeTax).toBe(Math.round(r[0].amountWithTax / 1.08));
  });

  it('tổng trọng số 0 thì chia đều', () => {
    const r = allocateToTotal(
      [
        { weight: 0, taxRate: null, quantity: 1 },
        { weight: 0, taxRate: null, quantity: 1 },
      ],
      101,
    );
    expect(r.map((a) => a.amountWithTax).sort()).toEqual([50, 51]);
    expect(r[0].amountBeforeTax).toBe(r[0].amountWithTax);
  });

  it('không có dòng thì rỗng', () => {
    expect(allocateToTotal([], 100)).toEqual([]);
  });
});

describe('toSinvoiceTaxRate', () => {
  it('null là -2, mức hợp lệ giữ nguyên, mức lạ báo lỗi', () => {
    expect(toSinvoiceTaxRate(null)).toBe(-2);
    expect(toSinvoiceTaxRate(8)).toBe(8);
    expect(() => toSinvoiceTaxRate(7)).toThrow('Thuế suất 7%');
  });
});

describe('buildSinvoiceDraftPayload', () => {
  it('payload TT78: mẫu, ký hiệu, payments, CCCD, tổng và gom thuế', () => {
    const p = buildSinvoiceDraftPayload(creds, {
      transactionUuid: 'GR-PDV-1-CUS-1',
      buyer,
      invoiceNote: 'Phiếu GR-PDV-1, xe 51A-12345',
      lines: [
        line({}),
        line({
          itemCode: 'PT01',
          itemName: 'Đèn pha',
          quantity: 2,
          amountBeforeTax: 3_000_000,
          amountWithTax: 3_300_000,
          taxRate: 10,
        }),
        line({
          itemCode: null,
          amountBeforeTax: 200_000,
          amountWithTax: 216_000,
        }),
      ],
    });
    expect(p.generalInvoiceInfo).toMatchObject({
      invoiceType: '1',
      templateCode: '1/001',
      invoiceSeries: 'C26TBV',
      currencyCode: 'VND',
      paymentStatus: false,
      transactionUuid: 'GR-PDV-1-CUS-1',
      invoiceNote: 'Phiếu GR-PDV-1, xe 51A-12345',
    });
    expect(p.payments).toEqual([{ paymentMethodName: 'TM/CK' }]);
    expect(p.buyerInfo).toMatchObject({
      buyerIdType: '1',
      buyerIdNo: '079123456789',
    });
    expect(p.buyerInfo).not.toHaveProperty('buyerTaxCode');
    expect(p.itemInfo[1]).toMatchObject({
      quantity: 2,
      unitPrice: 1_500_000,
      itemTotalAmountWithoutTax: 3_000_000,
      taxAmount: 300_000,
    });
    expect(p.itemInfo[2]).not.toHaveProperty('itemCode');
    expect(p.taxBreakdowns).toEqual([
      { taxPercentage: 8, taxableAmount: 1_200_000, taxAmount: 96_000 },
      { taxPercentage: 10, taxableAmount: 3_000_000, taxAmount: 300_000 },
    ]);
    expect(p.summarizeInfo).toEqual({
      totalAmountWithoutTax: 4_200_000,
      totalTaxAmount: 396_000,
      totalAmountWithTax: 4_596_000,
      totalAmountAfterDiscount: 4_200_000,
      discountAmount: 0,
    });
  });

  it('chiết khấu đã trừ vào đơn giá: SL 3, trước thuế 1.000.000 → đơn giá 2 số lẻ, lệch < 5đ', () => {
    const p = buildSinvoiceDraftPayload(creds, {
      transactionUuid: 'u',
      buyer,
      invoiceNote: null,
      lines: [line({ quantity: 3 })],
    });
    const it = p.itemInfo[0];
    expect(it.unitPrice).toBe(333_333.33);
    expect(
      Math.abs(it.quantity * it.unitPrice - it.itemTotalAmountWithoutTax),
    ).toBeLessThan(5);
    expect(p.generalInvoiceInfo).not.toHaveProperty('invoiceNote');
  });

  it('dòng không thuế gửi -2, tiền thuế 0', () => {
    const p = buildSinvoiceDraftPayload(creds, {
      transactionUuid: 'u',
      buyer,
      invoiceNote: null,
      lines: [line({ taxRate: null, amountWithTax: 1_000_000 })],
    });
    expect(p.itemInfo[0]).toMatchObject({ taxPercentage: -2, taxAmount: 0 });
    expect(p.taxBreakdowns).toEqual([
      { taxPercentage: -2, taxableAmount: 1_000_000, taxAmount: 0 },
    ]);
  });

  it('công ty có MST: gửi buyerLegalName + buyerTaxCode; không có dòng thì lỗi', () => {
    const p = buildSinvoiceDraftPayload(creds, {
      transactionUuid: 'u',
      buyer: {
        ...buyer,
        buyerName: null,
        buyerLegalName: 'Bảo hiểm PVI',
        buyerTaxCode: '0100110768',
        buyerIdNo: null,
      },
      invoiceNote: null,
      lines: [line({})],
    });
    expect(p.buyerInfo).toMatchObject({
      buyerLegalName: 'Bảo hiểm PVI',
      buyerTaxCode: '0100110768',
    });
    expect(p.buyerInfo).not.toHaveProperty('buyerIdType');
    expect(() =>
      buildSinvoiceDraftPayload(creds, {
        transactionUuid: 'u',
        buyer,
        invoiceNote: null,
        lines: [],
      }),
    ).toThrow('ít nhất một dòng');
  });
});
