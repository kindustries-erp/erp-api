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
    expect(summarizePosting(null, 'ghi chú')).toMatchObject({
      postingStatus: 'UNPOSTED',
      description: 'ghi chú',
      lines: [],
      isBalanced: true,
    });
  });

  it('bút toán đã duyệt: gộp dòng chia chi nhánh theo tài khoản', () => {
    const line = (id: string, accountId: string, debit: number) => ({
      id,
      accountId,
      accountCode: '112',
      accountName: 'TGNH',
      branchId: null,
      debit,
      credit: accountId === B ? 100 : 0,
      description: '',
    });
    const p = summarizePosting(
      {
        id: 'e1',
        status: 'POSTED',
        entryDate: '2026-12-01',
        description: 'CK',
        lines: [line('1', A, 50.5), line('2', A, 49.5), line('3', B, 0)],
      } as unknown as Parameters<typeof summarizePosting>[0],
      null,
    );
    expect(p).toMatchObject({
      postingStatus: 'POSTED',
      journalEntryIds: ['e1'],
      postingDate: '2026-12-01',
      totalDebit: 100,
      totalCredit: 100,
      isBalanced: true,
    });
    expect(p.lines[0]).toMatchObject({ accountId: A, debit: 100 });
  });
});
