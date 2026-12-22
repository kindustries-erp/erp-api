import { summarizeEinvoicePayload } from './einvoice-summary.helper';

const payload = {
  buyerInfo: {
    buyerLegalName: 'Bảo hiểm DBV',
    buyerTaxCode: '0102737963-038',
    buyerAddressLine: ' ',
  },
  itemInfo: [
    { selection: 2, itemName: 'Ghi chú' },
    { selection: 1, itemTotalAmountWithoutTax: 1_800_000 },
    { selection: 3, itemTotalAmountWithoutTax: 500_000 },
  ],
  summarizeInfo: {
    totalAmountWithoutTax: 1_300_000,
    totalTaxAmount: 104_000,
    totalAmountWithTax: 1_404_000,
  },
};

describe('summarizeEinvoicePayload', () => {
  it('người mua, số dòng dịch vụ, giảm trừ và tổng', () => {
    expect(summarizeEinvoicePayload(payload as never)).toEqual({
      buyerName: 'Bảo hiểm DBV',
      buyerTaxCode: '0102737963-038',
      buyerAddress: null,
      lineCount: 1,
      deductionAmount: 500_000,
      amountBeforeTax: 1_300_000,
      taxAmount: 104_000,
      totalAmountWithTax: 1_404_000,
    });
  });

  it('khách cá nhân lấy buyerName; không có payload thì null', () => {
    expect(
      summarizeEinvoicePayload({
        ...payload,
        buyerInfo: { buyerName: 'Chị Sương' },
      } as never)?.buyerName,
    ).toBe('Chị Sương');
    expect(summarizeEinvoicePayload(null)).toBeNull();
    expect(summarizeEinvoicePayload({} as never)).toBeNull();
  });
});
