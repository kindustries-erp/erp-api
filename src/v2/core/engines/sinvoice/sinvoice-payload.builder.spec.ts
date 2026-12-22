import {
  allocateToTotal,
  buildSinvoiceDraftPayload,
  toSinvoiceTaxRate,
} from './sinvoice-payload.builder';
import type {
  SinvoiceBuyerInput,
  SinvoiceItemInfo,
  SinvoiceLineInput,
} from './sinvoice.types';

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
  it('chia theo tỷ lệ, số nguyên đồng, phần dư dồn dòng lớn nhất', () => {
    expect(allocateToTotal([1_000_000, 100_000], 800_000)).toEqual([
      727_273, 72_727,
    ]);
    const r = allocateToTotal([1, 1, 1], 100);
    expect(r).toEqual([34, 33, 33]);
  });

  it('tổng trọng số 0 thì chia đều; không có dòng thì rỗng', () => {
    expect(allocateToTotal([0, 0], 101).sort()).toEqual([50, 51]);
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
      noteLine: null,
      discountLine: null,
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
      noteLine: null,
      discountLine: null,
      lines: [line({ quantity: 3 })],
    });
    const it = p.itemInfo[0] as SinvoiceItemInfo;
    expect(it.unitPrice).toBe(333_333.33);
    expect(
      Math.abs(it.quantity * it.unitPrice - it.itemTotalAmountWithoutTax),
    ).toBeLessThan(5);
  });

  it('ghi chú đầu bảng, giảm trừ cuối bảng trừ khỏi tổng; giảm trừ quá tiền hàng thì lỗi', () => {
    const input = {
      transactionUuid: 'u',
      buyer,
      noteLine: 'Sửa chữa xe 51A',
      lines: [line({})],
      discountLine: line({
        itemName: 'Giảm trừ',
        amountBeforeTax: 300_000,
        amountWithTax: 324_000,
      }),
    };
    const p = buildSinvoiceDraftPayload(creds, input);
    expect(p.itemInfo[0]).toEqual({
      lineNumber: 1,
      selection: 2,
      itemName: 'Sửa chữa xe 51A',
    });
    expect(p.itemInfo[1]).not.toHaveProperty('isIncreaseItem');
    expect(p.itemInfo[2]).toMatchObject({
      lineNumber: 3,
      selection: 3,
      isIncreaseItem: false,
      unitPrice: 300_000,
      taxAmount: 24_000,
    });
    expect(p.taxBreakdowns).toEqual([
      { taxPercentage: 8, taxableAmount: 700_000, taxAmount: 56_000 },
    ]);
    expect(p.summarizeInfo).toEqual({
      totalAmountWithoutTax: 700_000,
      totalTaxAmount: 56_000,
      totalAmountWithTax: 756_000,
      totalAmountAfterDiscount: 700_000,
      discountAmount: 300_000,
    });
    expect(() =>
      buildSinvoiceDraftPayload(creds, {
        ...input,
        discountLine: line({ amountBeforeTax: 2_000_000 }),
      }),
    ).toThrow('lớn hơn tiền hàng');
  });

  it('dòng không thuế gửi -2, tiền thuế 0', () => {
    const p = buildSinvoiceDraftPayload(creds, {
      transactionUuid: 'u',
      buyer,
      noteLine: null,
      discountLine: null,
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
      noteLine: null,
      discountLine: null,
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
        noteLine: null,
        discountLine: null,
        lines: [],
      }),
    ).toThrow('ít nhất một dòng');
  });
});
