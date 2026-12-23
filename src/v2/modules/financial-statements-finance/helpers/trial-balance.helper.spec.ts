import {
  buildTrialBalance,
  type TrialBalanceAccountRow,
} from './trial-balance.helper';

const row = (
  accountCode: string,
  baseCode: string,
  opening: number,
  debit: number,
  credit: number,
): TrialBalanceAccountRow => ({
  accountId: accountCode,
  accountCode,
  accountName: `TK ${accountCode}`,
  baseCode,
  baseName: `TK ${baseCode}`,
  accountType: null,
  opening,
  debit,
  credit,
});

describe('buildTrialBalance', () => {
  it('gộp TK con lên TK gốc, tách dư Nợ/Có và tổng Nợ = tổng Có', () => {
    const tb = buildTrialBalance([
      row('1111021', '1111', 50, 100, 30),
      row('1111011', '1111', 0, 20, 0),
      row('131021', '131', -50, 30, 120),
      row('5111021', '5111', 0, 0, 0),
    ]);
    const cash = tb.lines.find((l) => l.accountCode === '1111')!;
    expect(cash).toMatchObject({
      openingDebit: 50,
      debit: 120,
      credit: 30,
      closingDebit: 140,
      closingCredit: 0,
    });
    expect(cash.children.map((c) => c.accountCode)).toEqual([
      '1111021',
      '1111011',
    ]);
    const ar = tb.lines.find((l) => l.accountCode === '131')!;
    expect(ar).toMatchObject({ openingCredit: 50, closingCredit: 140 });
    expect(tb.totals.debit).toBe(tb.totals.credit);
    expect(tb.balanced).toBe(true);
  });

  it('báo không cân khi phát sinh lệch', () => {
    const tb = buildTrialBalance([row('1111', '1111', 0, 10, 0)]);
    expect(tb.balanced).toBe(false);
    expect(tb.lines[0].children).toEqual([]);
  });
});
