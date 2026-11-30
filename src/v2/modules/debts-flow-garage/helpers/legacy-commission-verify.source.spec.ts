import { toLedgerFacts } from './legacy-commission-verify.source';

describe('toLedgerFacts', () => {
  it('gom phiếu chi, khoản ghi nhận theo loại và cách; đọc dòng hoa hồng', () => {
    const f = toLedgerFacts({
      code: 'GR-1',
      completed_on: '2026-10-05',
      cost_overridden: false,
      broker: '3000',
      assessor: '0',
      general: '500',
      lines: { COMMISSION_BROKER: { original: '3000', settled: '2500' } },
      voucher_broker: '1000',
      voucher_assessor: '0',
      settlements: {
        'BROKER|WITHIN_PAID': '1500',
        'BROKER|OUTSIDE': '200',
        'GENERAL|OUTSIDE': '500',
      },
      has_auto_split: true,
      payable_balance: '0',
    });
    expect(f).toEqual({
      code: 'GR-1',
      completedOn: '2026-10-05',
      dues: { BROKER: 3000, ASSESSOR: 0, GENERAL: 500 },
      lines: { BROKER: { original: 3000, settled: 2500 } },
      added: { BROKER: 1200, ASSESSOR: 0 },
      within: { BROKER: 1500, ASSESSOR: 0, GENERAL: 0 },
      settlementTotals: { BROKER: 1700, ASSESSOR: 0, GENERAL: 500 },
      hasAutoSplit: true,
      payableBalance: 0,
    });
  });

  it('chi phí sửa đè ở V2 thì không có hoa hồng phải trả', () => {
    const f = toLedgerFacts({
      code: 'X',
      cost_overridden: true,
      broker: 9,
      general: 9,
    });
    expect(f.dues).toEqual({ BROKER: 0, ASSESSOR: 0, GENERAL: 0 });
    expect(f.lines).toEqual({});
  });
});
