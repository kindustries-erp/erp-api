import { BadRequestException } from '@nestjs/common';
import { CaseStatus } from '../entities/case-garage.enums';
import {
  mergeNativeQuote,
  nativeQuoteColumns,
  priceNativeQuote,
  type NativeQuote,
} from './case-native-quote.helper';

/** Hai dòng: 100k thuế 10% (giá vốn 30k) và 200k thuế 8%. */
const LINES = [
  { amountBeforeTax: '100000', amountWithTax: '110000', partsCost: '30000' },
  { amountBeforeTax: '200000', amountWithTax: '216000', partsCost: null },
];

const quoteOf = (input: Parameters<typeof mergeNativeQuote>[1]) =>
  mergeNativeQuote(null, input) as NativeQuote;

describe('mergeNativeQuote', () => {
  it('không gửi thì giữ, null cả nhóm thì xóa', () => {
    const prev = quoteOf({ driverName: 'An' });
    expect(mergeNativeQuote(prev, undefined)).toBe(prev);
    expect(mergeNativeQuote(prev, null)).toBeNull();
  });

  it('wantsInvoice: lưu lựa chọn, tính lại tiền không đổi, độc lập với hasVatInvoice', () => {
    const quote = quoteOf({ wantsInvoice: false });
    const saved = nativeQuoteColumns(
      quote,
      priceNativeQuote(LINES, quote),
      CaseStatus.QUOTED,
      null,
    ).quoteDetail;
    expect(saved).toMatchObject({ wantsInvoice: false, hasVatInvoice: true });
    expect(mergeNativeQuote(saved, { driverName: 'An' })?.wantsInvoice).toBe(
      false,
    );
  });

  it('field không gửi giữ nguyên, null là xóa, không nhận field tự tính', () => {
    const prev = quoteOf({ driverName: 'An', taxCode: '031' });
    const next = mergeNativeQuote(prev, {
      taxCode: null,
      odometerKm: 1200,
      totalPayableAmount: 1,
    } as never);
    expect(next).toMatchObject({
      driverName: 'An',
      taxCode: null,
      odometerKm: 1200,
      totalPayableAmount: null,
      isInsuranceVehicle: false,
    });
  });
});

describe('priceNativeQuote', () => {
  it('không có báo giá: bằng tổng các dòng như cách tính cũ', () => {
    expect(priceNativeQuote(LINES, null)).toMatchObject({
      preTax: 300000,
      discount: 0,
      afterDiscount: 300000,
      totalWithTax: 326000,
      vat: 26000,
      insurer: 0,
      customer: 326000,
      afterPenalty: null,
      cost: 30000,
    });
  });

  it('chiết khấu theo %: chia theo tỷ lệ dòng nên VAT vẫn đúng', () => {
    const p = priceNativeQuote(LINES, quoteOf({ discountRate: 10 }));
    expect(p).toMatchObject({
      discount: 30000,
      afterDiscount: 270000,
      totalWithTax: 293400,
      vat: 23400,
    });
  });

  it('chiết khấu theo số tiền', () => {
    const p = priceNativeQuote(LINES, quoteOf({ discountAmount: 60000 }));
    expect(p).toMatchObject({ afterDiscount: 240000, totalWithTax: 260800 });
  });

  it('chiết khấu vượt trước thuế thì 400', () => {
    expect(() =>
      priceNativeQuote(LINES, quoteOf({ discountAmount: 300001 })),
    ).toThrow(BadRequestException);
  });

  it('xe bảo hiểm: BH trả, khách trả phần còn lại, sau chế tài', () => {
    const p = priceNativeQuote(
      LINES,
      quoteOf({
        isInsuranceVehicle: true,
        insurerReceivableAmount: 200000,
        deductibleAmount: 50000,
        penaltyAmount: 10000,
      }),
    );
    expect(p).toMatchObject({
      insurer: 200000,
      customer: 126000,
      afterPenalty: 240000,
    });
  });

  it('BH trả vượt tổng phải thu thì 400', () => {
    expect(() =>
      priceNativeQuote(
        LINES,
        quoteOf({ isInsuranceVehicle: true, insurerReceivableAmount: 326001 }),
      ),
    ).toThrow('Bảo hiểm trả vượt tổng phải thu');
  });

  it.each([
    'insurerReceivableAmount',
    'deductibleAmount',
    'penaltyAmount',
    'insurerCommissionAmount',
  ])('xe không bảo hiểm nhập %s thì 400', (key) => {
    expect(() => priceNativeQuote(LINES, quoteOf({ [key]: 1000 }))).toThrow(
      BadRequestException,
    );
  });

  it('chi phí gồm giá vốn dòng, chi phí ngoài phiếu và cả ba loại hoa hồng', () => {
    const p = priceNativeQuote(
      LINES,
      quoteOf({
        isInsuranceVehicle: true,
        externalPartsCost: 1000,
        outsourceLaborCost: 2000,
        brokerCommissionAmount: 3000,
        insurerCommissionAmount: 4000,
        generalCommissionAmount: 5000,
      }),
    );
    expect(p.cost).toBe(45000);
    expect(p.generalCommission).toBe(5000);
  });

  it('không có dòng: không chia cho 0', () => {
    expect(priceNativeQuote([], quoteOf({ discountRate: 10 }))).toMatchObject({
      preTax: 0,
      totalWithTax: 0,
      vat: 0,
    });
  });
});

describe('nativeQuoteColumns', () => {
  it('điền số tự tính vào quote_detail và cột tiền; HH chung chỉ khi Hoàn thành', () => {
    const quote = quoteOf({
      isInsuranceVehicle: true,
      insurerReceivableAmount: 100000,
      discountRate: 10,
      generalCommissionAmount: 5000,
    });
    const p = priceNativeQuote(LINES, quote);
    const done = nativeQuoteColumns(
      quote,
      p,
      CaseStatus.COMPLETED,
      '84912345678',
    );
    expect(done).toMatchObject({
      vatAmount: '23400.00',
      insurerReceivableAmount: '100000.00',
      customerReceivableAmount: '193400.00',
      kgaraCommissionAmount: '5000.00',
      quoteDetail: {
        customerPhone: '84912345678',
        hasVatInvoice: true,
        preTaxAmount: 300000,
        discountAmount: 30000,
        goodsTotalAmount: 270000,
        totalPayableAmount: 293400,
        afterPenaltyAmount: 270000,
      },
    });
    expect(
      nativeQuoteColumns(quote, p, CaseStatus.IN_PROGRESS, null)
        .kgaraCommissionAmount,
    ).toBe('0.00');
  });

  it('không có báo giá thì để trống các cột báo giá', () => {
    const p = priceNativeQuote(LINES, null);
    expect(nativeQuoteColumns(null, p, CaseStatus.COMPLETED, null)).toEqual({
      quoteDetail: null,
      vatAmount: null,
      insurerReceivableAmount: null,
      customerReceivableAmount: null,
      kgaraCommissionAmount: '0.00',
    });
  });
});
