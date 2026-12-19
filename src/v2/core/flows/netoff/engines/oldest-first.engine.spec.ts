import { allocateOldestFirst } from './oldest-first.engine';

const docs = [
  { id: 'b', date: '2026-02-01', remaining: 10_000_000 },
  { id: 'a', date: '2026-01-01', remaining: 5_000_000 },
];

describe('allocateOldestFirst', () => {
  it('rải cũ nhất trước, chứng từ cuối nhận phần còn thiếu', () => {
    expect(allocateOldestFirst(12_000_000, docs)).toEqual([
      { targetId: 'a', amount: 5_000_000 },
      { targetId: 'b', amount: 7_000_000 },
    ]);
  });

  it('tiền dư sau khi trả hết thì không gắn vào đâu', () => {
    const out = allocateOldestFirst(20_000_000, docs);
    expect(out.reduce((sum, l) => sum + l.amount, 0)).toBe(15_000_000);
  });

  it('không còn tiền hoặc không còn nợ thì không đề xuất', () => {
    expect(allocateOldestFirst(0, docs)).toEqual([]);
    expect(allocateOldestFirst(-1, docs)).toEqual([]);
    expect(
      allocateOldestFirst(100, [{ id: 'x', date: null, remaining: 0 }]),
    ).toEqual([]);
  });

  it('số lẻ không bị sai do số thực; thiếu ngày xếp sau', () => {
    expect(
      allocateOldestFirst(0.3, [
        { id: 'n', date: null, remaining: 1 },
        { id: 'o', date: '2026-01-01', remaining: 0.1 },
      ]),
    ).toEqual([
      { targetId: 'o', amount: 0.1 },
      { targetId: 'n', amount: 0.2 },
    ]);
  });
});
