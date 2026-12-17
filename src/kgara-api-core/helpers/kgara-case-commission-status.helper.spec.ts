import { loadCaseCommissionStatus } from './kgara-case-commission-status.helper';

const kase = {
  id: 'case-1',
  tinhTrangDichVu: 1,
  rawData: { TienHoaHongMoiGioi: 3000000, TienFeedback: 500000 },
};

describe('loadCaseCommissionStatus', () => {
  it('đã trả gồm phiếu chi đúng loại và khoản ghi nhận; còn lại không âm', async () => {
    const runner = {
      query: jest
        .fn()
        .mockResolvedValueOnce([
          {
            voucherType: 'PAYMENT',
            paymentStatus: 'PAID',
            paymentContent: '6.1. HH môi giới',
            amount: '1000000',
          },
          {
            voucherType: 'PAYMENT',
            paymentStatus: 'PAID',
            paymentContent: '6.3. HH chung',
            amount: '700000',
          },
        ])
        .mockResolvedValueOnce([
          { commissionType: 'BROKER', method: 'WITHIN_PAID', amount: '400000' },
          { commissionType: 'BROKER', method: 'OUTSIDE', amount: '100000' },
        ]),
    };

    await expect(loadCaseCommissionStatus(runner, kase)).resolves.toEqual([
      {
        kind: 'broker',
        voucherContent: '6.1. HH môi giới',
        amount: 3000000,
        paid: 1500000,
        remaining: 1500000,
      },
      {
        kind: 'general',
        voucherContent: '6.3. HH chung',
        amount: 500000,
        paid: 700000,
        remaining: 0,
      },
    ]);
  });

  it('phiếu không có hoa hồng thì không truy vấn', async () => {
    const runner = { query: jest.fn() };

    await expect(
      loadCaseCommissionStatus(runner, { id: 'case-2', rawData: {} }),
    ).resolves.toEqual([]);
    expect(runner.query).not.toHaveBeenCalled();
  });
});
