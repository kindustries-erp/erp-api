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

  it('bỏ chiết khấu %: số tiền suy ra từ % cũ cũng bỏ; số tiền nhập tay thì giữ', () => {
    const byRate = { ...quoteOf({ discountRate: 10 }), discountAmount: 30000 };
    expect(mergeNativeQuote(byRate, { discountRate: 0 })).toMatchObject({
      discountRate: 0,
      discountAmount: null,
    });
    expect(
      mergeNativeQuote(byRate, { discountRate: null, discountAmount: 5000 }),
    ).toMatchObject({ discountRate: null, discountAmount: 5000 });
    const byAmount = quoteOf({ discountAmount: 7000 });
    expect(mergeNativeQuote(byAmount, { discountRate: 0 })).toMatchObject({
      discountAmount: 7000,
    });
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

  it('insurerName: lưu khi là xe bảo hiểm (bỏ khoảng trắng), tắt xe bảo hiểm thì xóa', () => {
    const insured = quoteOf({
      isInsuranceVehicle: true,
      insurerName: '  Bảo Việt  ',
    });
    expect(insured.insurerName).toBe('Bảo Việt');
    expect(mergeNativeQuote(insured, { driverName: 'An' })?.insurerName).toBe(
      'Bảo Việt',
    );
    expect(
      mergeNativeQuote(insured, { isInsuranceVehicle: false })?.insurerName,
    ).toBeNull();
    expect(quoteOf({ insurerName: 'PVI' }).insurerName).toBeNull();
    expect(
      quoteOf({ isInsuranceVehicle: true, insurerName: '  ' }).insurerName,
    ).toBeNull();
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

  it('xe bảo hiểm không tính thuế (chưa chọn, không xuất hóa đơn): BH trả = sau chế tài', () => {
    const p = priceNativeQuote(
      LINES,
      quoteOf({
        isInsuranceVehicle: true,
        insurerReceivableAmount: 999999,
        deductibleAmount: 50000,
        penaltyAmount: 10000,
      }),
    );
    expect(p).toMatchObject({
      totalWithTax: 300000,
      vat: 0,
      insurer: 240000,
      customer: 60000,
      afterPenalty: 240000,
    });
  });

  it('xe bảo hiểm tính thuế theo VAT bình quân của dòng', () => {
    const p = priceNativeQuote(
      LINES,
      quoteOf({
        isInsuranceVehicle: true,
        insuranceSplitWithTax: true,
        deductibleAmount: 50000,
        penaltyAmount: 10000,
      }),
    );
    expect(p).toMatchObject({
      totalWithTax: 326000,
      vat: 26000,
      insurer: 260800,
      customer: 65200,
    });
  });

  describe('phiếu GR-PDV2611-0032: dòng không VAT, mặc định 8%', () => {
    const NO_VAT = [
      {
        amountBeforeTax: '24920000',
        amountWithTax: '24920000',
        partsCost: null,
      },
    ];
    const base = {
      isInsuranceVehicle: true,
      discountAmount: 2925450,
      deductibleAmount: 1500000,
      penaltyAmount: 2492000,
    };

    it('khách muốn xuất hóa đơn thì tính thuế 8%', () => {
      const p = priceNativeQuote(
        NO_VAT,
        quoteOf({ ...base, wantsInvoice: true }),
      );
      expect(p).toMatchObject({
        afterDiscount: 21994550,
        afterPenalty: 18002550,
        totalWithTax: 23754114,
        insurer: 19442754,
        customer: 4311360,
      });
    });

    it('cờ tắt thì đè wantsInvoice: không thuế', () => {
      const p = priceNativeQuote(
        NO_VAT,
        quoteOf({ ...base, wantsInvoice: true, insuranceSplitWithTax: false }),
      );
      expect(p).toMatchObject({
        totalWithTax: 21994550,
        vat: 0,
        insurer: 18002550,
        customer: 3992000,
      });
    });
  });

  it.each(['insurerReceivableAmount', 'deductibleAmount', 'penaltyAmount'])(
    'xe không bảo hiểm nhập %s thì 400',
    (key) => {
      expect(() => priceNativeQuote(LINES, quoteOf({ [key]: 1000 }))).toThrow(
        BadRequestException,
      );
    },
  );

  it('xe không bảo hiểm vẫn nhập được hoa hồng GĐV, tính vào chi phí', () => {
    const base = priceNativeQuote(LINES, quoteOf({}));
    const p = priceNativeQuote(
      LINES,
      quoteOf({ insurerCommissionAmount: 4000 }),
    );
    expect(p.cost).toBe(base.cost + 4000);
    expect(p.customer).toBe(base.customer);
    expect(p.insurer).toBe(0);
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
      wantsInvoice: true,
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
      insurerReceivableAmount: '293400.00',
      customerReceivableAmount: '0.00',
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
