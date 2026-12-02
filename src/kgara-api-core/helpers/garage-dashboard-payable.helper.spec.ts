import {
  addCostBuckets,
  bucketCommissionAmounts,
  costPaidRate,
  unpaidCost,
  summarizeDebtPayable,
  DEBT_TRACKED_PAID_SQL,
  DEBT_TRACKED_SQL,
  loadDebtPayableBuckets,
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

  it('vụ không tính công nợ không vào đã thu, chi phí thuộc công nợ', () => {
    expect(DEBT_TRACKED_SQL).toBe('(c.exclude_from_debt IS NOT TRUE)');
    expect(DEBT_TRACKED_PAID_SQL).toBe(
      'SUM(CASE WHEN (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_da_thanh_toan, 0) ELSE 0 END)',
    );
  });

  it('phải trả theo phiếu: lọc công nợ, chi phí > 0, cộng đã chi qua join gộp, gom theo tháng', async () => {
    const calls: Record<string, unknown[][]> = {};
    const qb: Record<string, jest.Mock> = {};
    for (const m of [
      'clone',
      'leftJoin',
      'andWhere',
      'select',
      'addSelect',
      'groupBy',
      'addGroupBy',
    ]) {
      qb[m] = jest.fn((...args: unknown[]) => {
        (calls[m] ??= []).push(args);
        return qb;
      });
    }
    qb.getRawMany = jest.fn().mockResolvedValue([
      {
        month: '2026-10',
        group: 'oj',
        hasInvoice: true,
        payable: '1000',
        paid: '1200',
        balance: '0',
      },
      {
        month: '2026-10',
        group: 'other',
        hasInvoice: false,
        payable: '500',
        paid: '100',
        balance: '400',
      },
    ]);

    const res = await loadDebtPayableBuckets(qb as never);

    expect(calls.andWhere.map((a) => a[0])).toEqual([
      DEBT_TRACKED_SQL,
      '((COALESCE(gp.chi_phi, c.chi_phi, 0))::numeric > 0)',
    ]);
    expect(calls.leftJoin[0][1]).toBe('pay');
    const selects = calls.addSelect.map((a) => a[1]);
    expect(selects).toEqual([
      'group',
      'hasInvoice',
      'payable',
      'paid',
      'balance',
    ]);
    // Trả dư 200 của phiếu OJ không bù vào nợ 400 của phiếu khác.
    expect(res.payable['2026-10'].total).toBe(1500);
    expect(res.paid['2026-10'].total).toBe(1300);
    expect(res.balance['2026-10']).toMatchObject({
      total: 400,
      other: 400,
      oj: 0,
    });
  });

  it('tổng thanh phải trả = cộng các tháng, tỷ lệ như thẻ', () => {
    expect(
      summarizeDebtPayable([
        { payableTotal: 1000, paidCost: 300, payableCost: 750 },
        { payableTotal: 536, paidCost: 300, payableCost: 236 },
      ]),
    ).toEqual({
      totalCost: 1536,
      totalPaidCost: 600,
      totalPayableCost: 986,
      paymentRate: 39.1,
    });
    expect(summarizeDebtPayable([]).paymentRate).toBe(0);
  });
});
