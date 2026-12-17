import { CaseStatus } from '../entities/case-garage.enums';
import { mergeNativeQuote } from './case-native-quote.helper';
import {
  computeCaseTotals,
  computeLineAmounts,
  computeNativeCaseAmounts,
} from './case-totals.helper';

describe('case totals', () => {
  it('dòng có số lượng và đơn giá: trừ chiết khấu, cộng phụ phí, tính thuế', () => {
    const r = computeLineAmounts({
      quantity: 2,
      unitPrice: 100,
      lineDiscountAmount: 20,
      surchargeAmount: 10,
      taxRate: 10,
      productTypeCode: 'PT',
    });
    expect(r.amountBeforeTax).toBe('190.00');
    expect(r.amountWithTax).toBe('209.00');
    expect(r.partsAmount).toBe('190.00');
    expect(r.serviceAmount).toBe('0.00');
  });

  it('không có đơn giá: lấy từ serviceAmount + partsAmount', () => {
    const r = computeLineAmounts({ serviceAmount: 300, taxRate: 8 });
    expect(r.amountBeforeTax).toBe('300.00');
    expect(r.amountWithTax).toBe('324.00');
  });

  it('tổng header bỏ dòng đã xóa phía KGara và tính lợi nhuận', () => {
    const t = computeCaseTotals(
      [
        { amountBeforeTax: '100', amountWithTax: '110', partsCost: '30' },
        { amountBeforeTax: '50', amountWithTax: '55', partsCost: null },
        {
          amountBeforeTax: '999',
          amountWithTax: '999',
          externalDeletedAt: new Date(),
        },
      ],
      CaseStatus.COMPLETED,
      40,
    );
    expect(t).toEqual({
      totalAmountWithTax: '165.00',
      revenue: '150.00',
      cost: '30.00',
      profit: '120.00',
      outstandingAmount: '125.00',
    });
  });
});

describe('case totals theo trạng thái', () => {
  const lines = [
    { amountBeforeTax: '100', amountWithTax: '110', partsCost: '30' },
  ];

  it.each([
    CaseStatus.INTAKE,
    CaseStatus.QUOTED,
    CaseStatus.IN_PROGRESS,
    CaseStatus.CANCELLED,
  ])('%s: có tổng phải thu, để trống doanh thu, lãi, còn thu', (status) => {
    expect(computeCaseTotals(lines, status, 10)).toEqual({
      totalAmountWithTax: '110.00',
      revenue: null,
      cost: null,
      profit: null,
      outstandingAmount: null,
    });
  });

  it('hoàn thành và thu dư: còn thu bằng 0', () => {
    expect(
      computeCaseTotals(lines, CaseStatus.COMPLETED, 500).outstandingAmount,
    ).toBe('0.00');
  });
});

describe('case totals có đầu phiếu báo giá (phiếu nhập tay)', () => {
  const lines = [
    { amountBeforeTax: '100', amountWithTax: '110', partsCost: '30' },
  ];
  const quote = mergeNativeQuote(null, {
    isInsuranceVehicle: true,
    wantsInvoice: true,
    deductibleAmount: 40,
    discountRate: 10,
    externalPartsCost: 5,
    outsourceLaborCost: 5,
    brokerCommissionAmount: 2,
    insurerCommissionAmount: 2,
    generalCommissionAmount: 1,
  });

  it('hoàn thành: doanh thu sau chiết khấu, chi phí gồm chi phí ngoài và hoa hồng', () => {
    expect(computeCaseTotals(lines, CaseStatus.COMPLETED, 0, quote)).toEqual({
      totalAmountWithTax: '99.00',
      revenue: '90.00',
      cost: '45.00',
      profit: '45.00',
      outstandingAmount: '99.00',
    });
  });

  it('trả kèm cột báo giá: VAT, BH trả, khách trả, HH chung', () => {
    const { columns } = computeNativeCaseAmounts(
      lines,
      CaseStatus.COMPLETED,
      0,
      quote,
      '84912345678',
    );
    expect(columns).toMatchObject({
      vatAmount: '9.00',
      insurerReceivableAmount: '55.00',
      customerReceivableAmount: '44.00',
      kgaraCommissionAmount: '1.00',
    });
  });

  it('chưa hoàn thành: chỉ có tổng phải thu', () => {
    expect(computeCaseTotals(lines, CaseStatus.QUOTED, 0, quote)).toEqual({
      totalAmountWithTax: '99.00',
      revenue: null,
      cost: null,
      profit: null,
      outstandingAmount: null,
    });
  });
});
