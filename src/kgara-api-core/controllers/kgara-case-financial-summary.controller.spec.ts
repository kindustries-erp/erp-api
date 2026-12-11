import { KgaraCaseFinancialController } from './kgara-case-financial.controller';

describe('KgaraCaseFinancialController.getCaseFinancialSummary: đã chi', () => {
  it('tổng đã chi gồm hoa hồng đã trả, còn phải trả không gồm HH chung', async () => {
    const kase = {
      id: 'case-1',
      soChungTu: 'PDV-1',
      tinhTrangDichVu: 3,
      tienCoThue: 20000000,
      chiPhi: 10000000,
      rawData: { TienFeedback: 2000000, TienHoaHongMoiGioi: 3000000 },
    };
    const settlementRepo = {
      find: jest.fn().mockResolvedValue([
        {
          settlementType: 'PAYMENT',
          sourceChannel: 'ON_SYSTEM',
          amount: 6000000,
        },
      ]),
      manager: {
        query: jest
          .fn()
          .mockResolvedValue([])
          .mockResolvedValueOnce([
            {
              caseId: 'case-1',
              commissionPaid: '3000000',
              supplierExcess: '0',
            },
          ]),
      },
    };
    const controller = new KgaraCaseFinancialController(
      { findOne: jest.fn().mockResolvedValue(kase) } as never,
      { findOne: jest.fn().mockResolvedValue(null) } as never,
      settlementRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const summary = await controller.getCaseFinancialSummary('case-1');

    expect(summary.breakdown.payments).toEqual({
      directPaymentOnSystem: 6000000,
      directPaymentOffSystem: 0,
      commissionPaid: 3000000,
      supplierExcess: 0,
      totalPaid: 9000000,
      remainingPayable: 1000000,
    });
    expect(summary.targetCost).toBe(12000000);
    expect(summary.payableCost).toBe(10000000);
    expect(summary.commissionStatus.map((row) => row.remaining)).toEqual([
      3000000, 2000000,
    ]);
  });
});
