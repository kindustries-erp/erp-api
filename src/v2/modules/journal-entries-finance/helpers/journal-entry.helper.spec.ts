import {
  entryNoPrefix,
  mergeLines,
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

  it('tiền tố số chứng từ theo ngày hạch toán', () => {
    expect(entryNoPrefix('2026-12-01')).toBe('NKC-20261201');
  });
});
