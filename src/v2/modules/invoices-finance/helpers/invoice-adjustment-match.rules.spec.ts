import {
  checkMatches,
  matchBalances,
  overpaidWarnings,
} from './invoice-adjustment-match.rules';
import type { MatchInvoiceRow } from './invoice-adjustment-match.sql';

const row = (over: Partial<MatchInvoiceRow> = {}): MatchInvoiceRow => ({
  id: 'o',
  direction: 'OUT',
  invoice_no: '1827',
  serial_no: 'C26TGA',
  invoice_date: '2026-09-30',
  seller_tax_code: '0318',
  partner_tax_code: '0100',
  partner_name: 'A',
  tax_invoice_status: 5,
  total_amount: 1000,
  adjustment_amount: 0,
  adjustment_count: 0,
  effective_amount: 1000,
  paid_amount: 0,
  remaining_amount: 1000,
  linked: false,
  ...over,
});
const adjusting = (over: Partial<MatchInvoiceRow> = {}) =>
  row({
    id: 'a',
    invoice_no: '1840',
    invoice_date: '2026-10-05',
    tax_invoice_status: 3,
    total_amount: -400,
    effective_amount: -400,
    remaining_amount: -400,
    ...over,
  });
const pair = (a = 'a', o = 'o') => ({
  adjustingInvoiceId: a,
  originalInvoiceId: o,
});
const check = (pairs: ReturnType<typeof pair>[], rows: MatchInvoiceRow[]) =>
  checkMatches(pairs, new Map(rows.map((r) => [r.id, r])));

describe('checkMatches', () => {
  it('cho ghép giảm và tăng vào cùng một hóa đơn gốc, không phụ thuộc thứ tự', () => {
    const cut = adjusting({ total_amount: -1100 });
    const raise = adjusting({ id: 'b', total_amount: 200 });
    expect(check([pair(), pair('b')], [row(), cut, raise])).toEqual([]);
  });

  it.each<[string, Partial<MatchInvoiceRow>, Partial<MatchInvoiceRow>]>([
    ['đã được ghép', { linked: true }, {}],
    ['đang có hóa đơn điều chỉnh ghép vào', { adjustment_count: 1 }, {}],
    ['C26TGA-1840: đã bị thay thế hoặc hủy', { tax_invoice_status: 4 }, {}],
    [
      'không phải hóa đơn điều chỉnh',
      { tax_invoice_status: 1, total_amount: 5 },
      {},
    ],
    ['không làm thay đổi số tiền', { total_amount: 0 }, {}],
    ['C26TGA-1827: đã bị thay thế hoặc hủy', {}, { tax_invoice_status: 6 }],
    ['đã ghép vào hóa đơn khác', {}, { linked: true }],
    ['không phải hóa đơn gốc', {}, { total_amount: -1 }],
    ['khác chiều', {}, { direction: 'IN' }],
    ['khác người bán', {}, { seller_tax_code: null }],
    ['lập sau', {}, { invoice_date: '2026-11-01' }],
  ])('chặn: %s', (message, a, o) => {
    const issues = check([pair()], [row(o), adjusting(a)]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      code: 'MATCH_REJECTED',
      rowNumber: 1,
      message: expect.stringContaining(message) as string,
    });
  });

  it('chặn tổng giảm vượt giá trị đã trừ các lần ghép trước', () => {
    const original = row({ effective_amount: 700, adjustment_amount: -300 });
    const second = adjusting({ id: 'b' });
    const issues = check([pair(), pair('b')], [original, adjusting(), second]);
    expect(issues.map((i) => [i.code, i.ref?.id])).toEqual([
      ['OVER_ORIGINAL', 'o'],
    ]);
    expect(issues[0].message).toContain('100đ');
  });

  it('chặn hóa đơn lặp lại và ghép nối tiếp trong cùng lượt', () => {
    const other = row({ id: 'p' });
    expect(
      check([pair(), pair('a', 'p')], [row(), other, adjusting()])[0].code,
    ).toBe('DUPLICATE_ADJUSTING');
    const raise = adjusting({ id: 'b', total_amount: 50 });
    expect(
      check([pair('a', 'b'), pair('b')], [row(), adjusting(), raise]),
    ).toHaveLength(1);
    expect(check([pair('a', 'a')], [adjusting()])).toHaveLength(1);
  });
});

describe('số dư sau ghép', () => {
  it('số dư theo giá trị sau điều chỉnh; thu vượt chỉ cảnh báo', () => {
    const after = row({ effective_amount: 0, paid_amount: 1000 });
    expect(matchBalances([after])[0]).toMatchObject({
      total: 0,
      used: 1000,
      remaining: -1000,
      ref: { type: 'INVOICE', id: 'o', code: 'C26TGA-1827' },
    });
    expect(overpaidWarnings([after])).toEqual([
      expect.objectContaining({ code: 'OVERPAID', severity: 'warning' }),
    ]);
    expect(overpaidWarnings([row(), adjusting()])).toEqual([]);
  });
});
