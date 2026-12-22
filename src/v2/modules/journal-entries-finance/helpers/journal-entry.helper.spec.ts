import {
  entryNoPrefix,
  mergeLines,
  pinLineDimensions,
  splitLinesByBranch,
} from './journal-entry.helper';

const lines = [
  { accountId: '6422', debit: 101, credit: 0, description: 'x' },
  { accountId: '331', debit: 0, credit: 101, description: 'x' },
];

describe('journal-entry.helper', () => {
  it('chia bình quân theo chi nhánh rồi gộp lại ra như cũ', () => {
    const split = splitLinesByBranch(lines, ['a', 'b']);
    expect(split.map((l) => l.branchId).sort()).toEqual(['a', 'a', 'b', 'b']);
    expect(mergeLines(split)).toEqual(
      lines.map((l) => ({ ...l, branchId: null })),
    );
  });

  it('bút toán lệch thì giữ nguyên dòng', () => {
    const uneven = [{ ...lines[0] }];
    expect(splitLinesByBranch(uneven, ['a', 'b'])).toHaveLength(1);
  });

  it('ghim vế tiền: dòng tiền chia 2 chi nhánh thì vế tiền về một dòng ở chi nhánh danh mục, vẫn cân', () => {
    const receipt = [
      { accountId: '11211', debit: 101, credit: 0, description: 'x' },
      { accountId: '131', debit: 0, credit: 101, description: 'x' },
    ];
    const pin = { accountId: '11211', branchId: 'dt', invoiceFlag: 0 as const };
    const out = pinLineDimensions(splitLinesByBranch(receipt, ['pq', 'dt']), [
      pin,
    ]);
    const money = out.filter((l) => l.accountId === '11211');
    expect(money).toEqual([
      expect.objectContaining({
        debit: 101,
        credit: 0,
        branchId: 'dt',
        invoiceFlag: 0,
      }),
    ]);
    expect(
      out
        .filter((l) => l.accountId === '131')
        .map((l) => l.branchId)
        .sort(),
    ).toEqual(['dt', 'pq']);
    const sum = (k: 'debit' | 'credit') =>
      out.reduce((total, l) => total + l[k], 0);
    expect(sum('debit')).toBe(sum('credit'));
  });

  it('ghim: không có pin thì trả nguyên mảng; vế Nợ và Có của cùng TK không gộp', () => {
    expect(pinLineDimensions(lines)).toBe(lines);
    const both = [
      { accountId: '1111', debit: 5, credit: 0, description: 'x' },
      { accountId: '1111', debit: 0, credit: 5, description: 'x' },
    ];
    const pin = { accountId: '1111', branchId: 'pq', invoiceFlag: 1 as const };
    expect(pinLineDimensions(both, [pin])).toHaveLength(2);
  });

  it('tiền tố số chứng từ theo ngày hạch toán', () => {
    expect(entryNoPrefix('2026-12-01')).toBe('NKC-20261201');
  });
});
