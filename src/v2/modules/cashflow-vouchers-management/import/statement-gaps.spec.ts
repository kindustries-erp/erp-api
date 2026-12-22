import { findStatementGaps, type GapRow } from './statement-gaps';

/** Dựng chuỗi sao kê từ số dư đầu: mỗi phần tử là [ngày, thu − chi]. */
const chain = (start: number, moves: [string, number][]): GapRow[] => {
  let balance = start;
  return moves.map(([date, net]) => {
    balance += net;
    return { date, net, balance };
  });
};
const opening = { periodDate: '2026-09-01', amount: 100 };
const full = chain(100, [
  ['2026-09-10', 20],
  ['2026-09-30', -5],
  ['2026-10-05', 30],
  ['2026-10-20', 7],
  ['2026-11-01', -10],
]);

describe('findStatementGaps', () => {
  it('sao kê đủ thì không có khoảng thiếu, kể cả khi chưa nhập đầu kỳ', () => {
    const complete = { status: 'COMPLETE', gaps: [] };
    expect(findStatementGaps(full, opening)).toEqual(complete);
    expect(findStatementGaps(full, null)).toEqual(complete);
  });

  it('thiếu một đoạn: báo ngày hai bên và số tiền; bù một phần thì hẹp lại, bù đủ thì hết', () => {
    const without = (...i: number[]) => full.filter((_, n) => !i.includes(n));
    expect(findStatementGaps(without(2, 3), opening).gaps).toEqual([
      {
        kind: 'BETWEEN',
        fromDate: '2026-09-30',
        toDate: '2026-11-01',
        amount: 37,
      },
    ]);
    expect(findStatementGaps(without(3), opening).gaps).toEqual([
      {
        kind: 'BETWEEN',
        fromDate: '2026-10-05',
        toDate: '2026-11-01',
        amount: 7,
      },
    ]);
    expect(findStatementGaps(full, opening).status).toBe('COMPLETE');
  });

  it('nhiều khoảng thiếu thì báo từng khoảng', () => {
    const rows = full.filter((_, n) => n !== 1 && n !== 3);
    expect(findStatementGaps(rows, opening).gaps.map((g) => g.amount)).toEqual([
      -5, 7,
    ]);
  });

  it('thứ tự dòng trong ngày không ảnh hưởng', () => {
    const rows = chain(0, [
      ['2026-10-01', 50],
      ['2026-10-01', -20],
      ['2026-10-01', 8],
      ['2026-10-02', 1],
    ]);
    for (const order of [
      [2, 0, 1, 3],
      [1, 2, 0, 3],
      [3, 2, 1, 0],
    ]) {
      const shuffled = order.map((i) => rows[i]);
      expect(findStatementGaps(shuffled, null).status).toBe('COMPLETE');
    }
  });

  it('thiếu ngay trong một ngày', () => {
    const rows = chain(100, [
      ['2026-10-01', 1],
      ['2026-10-02', 50],
      ['2026-10-02', -20],
      ['2026-10-02', 8],
      ['2026-10-03', 1],
    ]);
    expect(
      findStatementGaps(
        rows.filter((_, n) => n !== 2),
        opening,
      ).gaps,
    ).toEqual([
      {
        kind: 'WITHIN_DAY',
        fromDate: '2026-10-02',
        toDate: '2026-10-02',
        amount: -20,
      },
    ]);
  });

  it('ngày thu chi đi vòng về số dư cũ không bị coi là đứt', () => {
    const rows = chain(0, [
      ['2026-10-01', 100],
      ['2026-10-01', -100],
      ['2026-10-02', 70],
      ['2026-10-02', -70],
      ['2026-10-03', 5],
    ]);
    expect(findStatementGaps(rows, null).status).toBe('COMPLETE');
    expect(
      findStatementGaps(rows, { periodDate: '2026-10-01', amount: 0 }).status,
    ).toBe('COMPLETE');
  });

  it('dòng không có số dư bù vào phần thiếu', () => {
    const rows = full.filter((_, n) => n !== 2 && n !== 3);
    const manual = (net: number) => ({
      date: '2026-10-15',
      net,
      balance: null,
    });
    expect(findStatementGaps([...rows, manual(37)], opening).status).toBe(
      'COMPLETE',
    );
    expect(
      findStatementGaps([...rows, manual(30)], opening).gaps[0].amount,
    ).toBe(7);
  });

  it('dòng nhập tay thừa khi sao kê vẫn nối khớp thì không báo thiếu', () => {
    const extra = { date: '2026-10-15', net: 999, balance: null };
    expect(findStatementGaps([...full, extra], opening).status).toBe(
      'COMPLETE',
    );
  });

  it('không nối với số dư đầu kỳ; dòng trước ngày đầu kỳ không tính', () => {
    expect(findStatementGaps(full.slice(1), opening).gaps).toEqual([
      {
        kind: 'OPENING',
        fromDate: '2026-09-01',
        toDate: '2026-09-30',
        amount: 20,
      },
    ]);
    const older = chain(1, [['2026-08-01', 5]]);
    expect(findStatementGaps([...older, ...full], opening).status).toBe(
      'COMPLETE',
    );
  });

  it('đứt trong ngày cuối: báo ngày nhưng không đoán số tiền', () => {
    const rows = chain(0, [
      ['2026-10-01', 1],
      ['2026-10-02', 50],
      ['2026-10-02', -20],
      ['2026-10-02', 8],
    ]).filter((_, n) => n !== 2);
    expect(findStatementGaps(rows, null).gaps).toEqual([
      {
        kind: 'WITHIN_DAY',
        fromDate: '2026-10-02',
        toDate: '2026-10-02',
        amount: null,
      },
    ]);
  });

  it('số lẻ không sinh chênh lệch giả', () => {
    const rows = chain(0, [
      ['2026-10-01', 0.1],
      ['2026-10-02', 0.2],
      ['2026-10-03', 0.3],
    ]);
    expect(findStatementGaps(rows, null).status).toBe('COMPLETE');
  });

  it('không dòng nào có số dư thì nói là không dò được', () => {
    const rows = full.map((r) => ({ ...r, balance: null }));
    expect(findStatementGaps(rows, opening)).toEqual({
      status: 'NO_BALANCE',
      gaps: [],
    });
    expect(findStatementGaps([], null).status).toBe('NO_BALANCE');
  });
});
