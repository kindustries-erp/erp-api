import type { InvoicePartnerDebtResponseDto } from '../dto/invoice-partner-debt.dto';
import {
  buildPartnerDebt,
  type PartnerDebtInvoice,
} from './invoice-partner-debt.helper';

const AS_OF = '2026-12-19';
const inv = (
  id: string,
  over: Partial<PartnerDebtInvoice> = {},
): PartnerDebtInvoice => ({
  id,
  date: '2026-12-01',
  total: 100,
  status: 1,
  adjustment: 0,
  linked: false,
  ...over,
});

/** AC-3 và AC-4. */
function expectBalanced(result: InvoicePartnerDebtResponseDto) {
  const { totals, aging, notes, months } = result;
  const aged = Object.values(aging).reduce((sum, value) => sum + value, 0);
  expect(aged + notes.unmatchedReduction.amount).toBeCloseTo(totals.remaining);
  expect(
    totals.invoiced -
      totals.collected +
      notes.overCollected.amount -
      notes.offsetImbalance,
  ).toBeCloseTo(totals.remaining);
  if (months.length)
    expect(months[months.length - 1].balance).toBeCloseTo(
      totals.invoiced - totals.collected,
    );
}

describe('buildPartnerDebt', () => {
  it('chia tuổi nợ đúng ranh giới 30, 60, 90 ngày', () => {
    const result = buildPartnerDebt(
      [
        inv('a', { date: '2026-11-19', total: 1 }),
        inv('b', { date: '2026-11-18', total: 2 }),
        inv('c', { date: '2026-10-19', total: 4 }),
        inv('d', { date: '2026-09-20', total: 8 }),
        inv('e', { date: '2026-12-31', total: 16 }),
      ],
      [],
      AS_OF,
    );
    expect(result.aging).toEqual({
      aging0_30: 17,
      aging31_60: 2,
      aging61_90: 12,
      agingOver90: 0,
    });
    expectBalanced(result);
  });

  it('tiền về xếp theo tháng dòng tiền, tỷ lệ thu theo tháng hóa đơn', () => {
    const result = buildPartnerDebt(
      [inv('a', { date: '2026-01-10' }), inv('b', { date: '2026-04-02' })],
      [
        { invoiceId: 'a', month: '2026-03', amount: 40 },
        { invoiceId: 'b', month: '2026-04', amount: 100 },
      ],
      AS_OF,
    );
    expect(result.months).toEqual([
      {
        month: '2026-01',
        invoiced: 100,
        collected: 0,
        balance: 100,
        collectionRate: 40,
      },
      {
        month: '2026-02',
        invoiced: 0,
        collected: 0,
        balance: 100,
        collectionRate: undefined,
      },
      {
        month: '2026-03',
        invoiced: 0,
        collected: 40,
        balance: 60,
        collectionRate: undefined,
      },
      {
        month: '2026-04',
        invoiced: 100,
        collected: 100,
        balance: 60,
        collectionRate: 100,
      },
    ]);
    expectBalanced(result);
  });

  it('HĐ điều chỉnh đã ghép trừ vào HĐ gốc, chưa ghép thì hiện riêng', () => {
    const matched = buildPartnerDebt(
      [
        inv('goc', { status: 5, adjustment: -30 }),
        inv('dc', { status: 3, total: -30, linked: true }),
      ],
      [],
      AS_OF,
    );
    expect(matched.totals.remaining).toBe(70);
    expect(matched.aging.aging0_30).toBe(70);
    expect(matched.notes.unmatchedReduction).toEqual({ count: 0, amount: 0 });
    expectBalanced(matched);

    const unmatched = buildPartnerDebt(
      [inv('goc', { status: 5 }), inv('dc', { status: 3, total: -30 })],
      [],
      AS_OF,
    );
    expect(unmatched.totals.remaining).toBe(70);
    expect(unmatched.aging.aging0_30).toBe(100);
    expect(unmatched.notes.unmatchedReduction).toEqual({
      count: 1,
      amount: -30,
    });
    expectBalanced(unmatched);
  });

  it('HĐ điều chỉnh tăng đã ghép cộng vào nợ của HĐ gốc', () => {
    const result = buildPartnerDebt(
      [
        inv('goc', { status: 5, adjustment: 20 }),
        inv('tang', { status: 3, total: 20, linked: true }),
      ],
      [{ invoiceId: 'goc', month: '2026-12', amount: 100 }],
      AS_OF,
    );
    expect(result.totals.remaining).toBe(20);
    expect(result.notes.overCollected.count).toBe(0);
    expect(result.notes.offsetImbalance).toBe(0);
    expectBalanced(result);
  });

  it('HĐ điều chỉnh tăng chưa ghép (trạng thái 3, số dương) trừ tiền đã thu như HĐ thường', () => {
    const result = buildPartnerDebt(
      [inv('tang', { status: 3 })],
      [{ invoiceId: 'tang', month: '2026-12', amount: 40 }],
      AS_OF,
    );
    expect(result.totals.remaining).toBe(60);
    expectBalanced(result);
  });

  it('thu vượt không thành nợ âm và được ghi chú', () => {
    const result = buildPartnerDebt(
      [inv('a'), inv('b')],
      [{ invoiceId: 'a', month: '2026-12', amount: 130 }],
      AS_OF,
    );
    expect(result.totals.remaining).toBe(100);
    expect(result.notes.overCollected).toEqual({ count: 1, amount: 30 });
    expectBalanced(result);
  });

  it('HĐ bị thay thế, bị hủy không tính; tiền còn gắn được ghi chú', () => {
    const result = buildPartnerDebt(
      [inv('a'), inv('cu', { status: 4 }), inv('huy', { status: 6 })],
      [{ invoiceId: 'cu', month: '2026-05', amount: 55 }],
      AS_OF,
    );
    expect(result.totals).toMatchObject({
      invoiceCount: 1,
      invoiced: 100,
      collected: 0,
    });
    expect(result.notes.inactiveInvoices).toEqual({ count: 1, amount: 55 });
    expect(result.months.map((m) => m.month)).toEqual(['2026-12']);
    expectBalanced(result);
  });

  it('phần bù chỉ có một vế được tách ra để số vẫn khớp', () => {
    const result = buildPartnerDebt(
      [
        // HĐ điều chỉnh đổi MST người mua nên nằm ngoài phạm vi đối tác này.
        inv('goc', { status: 5, adjustment: -30 }),
      ],
      [],
      AS_OF,
    );
    expect(result.notes.offsetImbalance).toBe(30);
    expectBalanced(result);
  });

  it('không có hóa đơn thì trả số 0', () => {
    const result = buildPartnerDebt([], [], AS_OF);
    expect(result.months).toEqual([]);
    expect(result.totals.collectionRate).toBeUndefined();
    expectBalanced(result);
  });
});
