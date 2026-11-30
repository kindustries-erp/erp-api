import {
  addCostBuckets,
  bucketCommissionAmounts,
  costPaidRate,
  unpaidCost,
} from './garage-dashboard-payable.helper';

describe('phải trả trên dashboard', () => {
  it('gom HH chung theo tháng, nhóm và có hay không hóa đơn', () => {
    const buckets = bucketCommissionAmounts(
      [
        { month: '2026-10', group: 'oj', hasInvoice: true, general: '100' },
        { month: '2026-10', group: 'other', hasInvoice: false, general: 50 },
        { month: '2026-11', group: 'oj', hasInvoice: false, general: null },
      ],
      'general',
    );

    expect(buckets['2026-10']).toMatchObject({
      total: 150,
      withInvoice: 100,
      noInvoice: 50,
      oj: 100,
      ojWithInvoice: 100,
      ojNoInvoice: 0,
      other: 50,
      otherNoInvoice: 50,
      suaChuaChung: 0,
    });
    expect(buckets['2026-11'].total).toBe(0);
  });

  it('cộng hoa hồng đã trả vào số đã chi theo từng nhóm, thiếu bên nào coi là 0', () => {
    const paid = bucketCommissionAmounts(
      [
        {
          month: '2026-10',
          group: 'oj',
          hasInvoice: true,
          general: 0,
          commissionPaid: '70',
        },
      ],
      'commissionPaid',
    )['2026-10'];
    const settled = { ...addCostBuckets(), total: 30, oj: 30 };

    expect(addCostBuckets(settled, paid)).toMatchObject({
      total: 100,
      oj: 100,
      ojWithInvoice: 70,
      other: 0,
    });
    expect(addCostBuckets(undefined, paid).total).toBe(70);
  });

  it('phải trả = chi phí trừ HH chung, trả dư không âm', () => {
    expect(unpaidCost(1000, 100, 300)).toBe(600);
    expect(unpaidCost(1000, 100, 950)).toBe(0);
    expect(costPaidRate(1000, 100, 450)).toBe(50);
    expect(costPaidRate(100, 100, 0)).toBe(100);
  });
});
