import { BadRequestException } from '@nestjs/common';

import { cleanPostingLines, summarizePosting } from './cashflow-posting.helper';

const A = 'acc-a';
const B = 'acc-b';

describe('cleanPostingLines', () => {
  it('chuẩn hóa và giữ dòng cân', () => {
    expect(
      cleanPostingLines([
        { accountId: A, debit: 100.005, credit: 0, description: ' thu ' },
        { accountId: B, debit: 0, credit: 100.01 },
      ]),
    ).toEqual([
      { accountId: A, debit: 100.01, credit: 0, description: 'thu' },
      { accountId: B, debit: 0, credit: 100.01, description: '' },
    ]);
  });

  it.each([
    ['rỗng', []],
    ['dòng có cả Nợ và Có', [{ accountId: A, debit: 1, credit: 1 }]],
    ['dòng bằng 0', [{ accountId: A, debit: 0, credit: 0 }]],
    [
      'lệch Nợ/Có',
      [
        { accountId: A, debit: 10, credit: 0 },
        { accountId: B, debit: 0, credit: 9 },
      ],
    ],
  ])('chặn %s', (_n, lines) => {
    expect(() => cleanPostingLines(lines)).toThrow(BadRequestException);
  });
});

describe('summarizePosting', () => {
  it('chưa có bút toán: UNPOSTED với diễn giải dự phòng', () => {
    expect(summarizePosting([], 'ghi chú')).toMatchObject({
      postingStatus: 'UNPOSTED',
      description: 'ghi chú',
      lines: [],
      isBalanced: true,
    });
  });

  it('nhiều chi nhánh: gộp theo tài khoản, không có journalEntryId đơn', () => {
    const entry = (id: string, amount: number) => ({
      id,
      date: new Date('2026-12-01T00:00:00Z'),
      description: 'CK',
      lines: [
        {
          id: `${id}-1`,
          accountId: A,
          debit: amount,
          credit: 0,
          account: { accountCode: '112', accountName: 'TGNH' },
        },
        { id: `${id}-2`, accountId: B, debit: 0, credit: amount },
      ],
    });
    const p = summarizePosting([entry('e1', 50.5), entry('e2', 49.5)], null);
    expect(p).toMatchObject({
      postingStatus: 'POSTED',
      journalEntryId: null,
      journalEntryIds: ['e1', 'e2'],
      postingDate: '2026-12-01',
      totalDebit: 100,
      totalCredit: 100,
      isBalanced: true,
    });
    expect(p.lines[0]).toMatchObject({
      accountId: A,
      accountCode: '112',
      debit: 100,
    });
  });
});
