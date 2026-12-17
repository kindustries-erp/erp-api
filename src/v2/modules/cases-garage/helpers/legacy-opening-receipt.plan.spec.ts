import {
  LEGACY_RECEIPT_NOTE,
  LegacyCaseInput,
  planLegacyOpeningReceipts,
} from './legacy-opening-receipt.plan';

const base: LegacyCaseInput = {
  caseId: 'c1',
  receiptCount: 0,
  paid: 1_000_000,
  paidCustomer: 1_000_000,
  paidInsurer: 0,
  totalWithTax: 1_500_000,
  issuedDate: '2026-01-10',
  completedDate: '2026-01-15',
  customerName: ' Khách A ',
  insurerName: 'Bảo hiểm B',
};

describe('planLegacyOpeningReceipts', () => {
  it('tạo một dòng thu của khách, ngoài hệ thống, kèm ghi chú KGara', () => {
    expect(planLegacyOpeningReceipts(base)).toEqual({
      skip: null,
      dateFromIssue: false,
      rows: [
        {
          caseId: 'c1',
          settlementType: 'RECEIPT',
          sourceChannel: 'OFF_SYSTEM_MANUAL',
          paymentMethod: 'OTHER',
          payerType: 'KH',
          category: 'KGARA_OPENING_PAYMENT',
          amount: 1_000_000,
          transDate: '2026-01-15',
          partnerName: 'Khách A',
          note: LEGACY_RECEIPT_NOTE,
        },
      ],
    });
  });

  it('tách dòng theo khách và bảo hiểm', () => {
    const plan = planLegacyOpeningReceipts({
      ...base,
      paidCustomer: 400_000,
      paidInsurer: 600_000,
    });
    if (plan.skip) throw new Error(plan.skip);
    expect(plan.rows.map((r) => [r.payerType, r.amount])).toEqual([
      ['KH', 400_000],
      ['BH', 600_000],
    ]);
    expect(plan.rows[1].partnerName).toBe('Bảo hiểm B');
  });

  it('lấy ngày phát sinh khi chưa có ngày hoàn thành', () => {
    const plan = planLegacyOpeningReceipts({ ...base, completedDate: null });
    if (plan.skip) throw new Error(plan.skip);
    expect(plan.dateFromIssue).toBe(true);
    expect(plan.rows[0].transDate).toBe('2026-01-10');
  });

  it.each([
    ['HAS_RECEIPT', { receiptCount: 1 }],
    ['NOTHING_PAID', { paid: 0, paidCustomer: 0 }],
    ['NOT_LEGACY', { issuedDate: '2026-07-01' }],
    ['NOT_LEGACY', { issuedDate: null }],
    ['SPLIT_MISMATCH', { paidCustomer: 900_000 }],
    ['OVER_TOTAL', { totalWithTax: 900_000 }],
  ] as const)('bỏ qua: %s', (skip, patch) => {
    expect(planLegacyOpeningReceipts({ ...base, ...patch })).toEqual({ skip });
  });
});
