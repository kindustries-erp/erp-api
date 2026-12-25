import type { PostingLine } from '../contracts/posting-flow-core.contract';
import {
  BOOK_TRANSFER_DESCRIPTION,
  balanceBooks,
  bookOf,
  mixesBooks,
  splitByBook,
} from './posting-book-balance';

const T = '1388';
const line = (
  accountId: string,
  debit: number,
  credit: number,
  branchId: string,
  invoiceFlag: number | null,
): PostingLine => ({
  accountId,
  debit,
  credit,
  description: 'x',
  branchId,
  invoiceFlag,
});

/** Nợ − Có theo từng (chi nhánh, Y), đơn vị xu. */
const books = (lines: PostingLine[]) => {
  const out: Record<string, number> = {};
  for (const l of lines) {
    const key = `${l.branchId}|${l.invoiceFlag}`;
    out[key] = (out[key] ?? 0) + Math.round((l.debit - l.credit) * 100);
  }
  return out;
};
const transfers = (lines: PostingLine[]) =>
  lines
    .filter((l) => l.accountId === T)
    .map((l) => [l.branchId, l.invoiceFlag, l.debit, l.credit]);

const expectEveryBookBalanced = (lines: PostingLine[]) =>
  Object.values(books(lines)).forEach((net) => expect(net).toBe(0));

describe('balanceBooks', () => {
  it('khách không lấy HĐ trả vào TK công ty: thêm cặp 1388 ở hai sổ', () => {
    const out = balanceBooks(
      [line('1121', 3_000_000, 0, 'dt', 1), line('131', 0, 3_000_000, 'dt', 0)],
      T,
    );
    expect(transfers(out)).toEqual([
      ['dt', 1, 0, 3_000_000],
      ['dt', 0, 3_000_000, 0],
    ]);
    expect(out.find((l) => l.accountId === T)?.description).toBe(
      BOOK_TRANSFER_DESCRIPTION,
    );
    expectEveryBookBalanced(out);
  });

  it('trả gộp một phần cấn HĐ (Y1) và phần không HĐ (Y0) từ TK sổ tài chính', () => {
    const out = balanceBooks(
      [
        line('1121', 10, 0, 'pq', 1),
        line('131', 0, 6, 'pq', 1),
        line('131', 0, 4, 'pq', 0),
      ],
      T,
    );
    expect(transfers(out)).toEqual([
      ['pq', 1, 0, 4],
      ['pq', 0, 4, 0],
    ]);
    expectEveryBookBalanced(out);
  });

  it('một hóa đơn trả từ TK sổ quản trị: phần cấn HĐ ở Y1, tiền ở Y0', () => {
    const out = balanceBooks(
      [line('331', 7.5, 0, 'pq', 1), line('1111', 0, 7.5, 'pq', 0)],
      T,
    );
    expect(transfers(out)).toEqual([
      ['pq', 1, 0, 7.5],
      ['pq', 0, 7.5, 0],
    ]);
    expectEveryBookBalanced(out);
  });

  it('chia 2 chi nhánh, tiền ghim ở ĐT: mỗi chi nhánh và mỗi sổ đều cân', () => {
    const out = balanceBooks(
      [
        line('1121', 100, 0, 'dt', 1),
        line('131', 0, 50, 'pq', 1),
        line('131', 0, 50, 'dt', 1),
      ],
      T,
    );
    expect(transfers(out)).toEqual([
      ['dt', 1, 0, 50],
      ['pq', 1, 50, 0],
    ]);
    expectEveryBookBalanced(out);
    const sum = out
      .filter((l) => l.accountId === T)
      .reduce((s, l) => s + l.debit - l.credit, 0);
    expect(sum).toBe(0);
  });

  it('không lệch thì trả nguyên mảng (giữ chữ ký dòng)', () => {
    const lines = [line('1121', 5, 0, 'pq', 1), line('131', 0, 5, 'pq', 1)];
    expect(balanceBooks(lines, T)).toBe(lines);
  });

  it('không có TK trung gian, có dòng chưa rõ Y, hoặc tổng lệch thì không đụng', () => {
    const lines = [line('1121', 5, 0, 'pq', 1), line('131', 0, 5, 'pq', 0)];
    expect(balanceBooks(lines, null)).toBe(lines);
    const unknown = [lines[0], { ...lines[1], invoiceFlag: null }];
    expect(balanceBooks(unknown, T)).toBe(unknown);
    const uneven = [lines[0], { ...lines[1], credit: 4 }];
    expect(balanceBooks(uneven, T)).toBe(uneven);
  });

  it('dòng tiền chưa phân chi nhánh (vế đối ứng không có CN): không sinh 1388 mồ côi', () => {
    const lines = [
      line('1111', 12345, 0, 'dt', 1),
      { ...line('131', 0, 12345, 'dt', 0), branchId: null },
    ];
    expect(balanceBooks(lines, T)).toBe(lines);
  });
});

describe('splitByBook', () => {
  const line = (
    debit: number,
    credit: number,
    invoiceFlag: 0 | 1 | null,
    accountId = 'A',
  ) => ({
    accountId,
    debit,
    credit,
    description: '',
    branchId: 'B',
    invoiceFlag,
  });

  it('dòng cùng một sổ thì giữ một bút toán mang cờ của sổ đó', () => {
    const lines = [line(100, 0, 1), line(0, 100, 1)];
    expect(splitByBook(lines)).toEqual([{ invoiceFlag: 1, lines }]);
    expect(bookOf(lines)).toBe(1);
  });

  it('hai sổ đã tự cân thì tách thành hai phần, sổ có hóa đơn trước', () => {
    const lines = [
      line(100, 0, 1),
      line(0, 100, 0),
      line(0, 100, 1, 'X'),
      line(100, 0, 0, 'X'),
    ];
    const parts = splitByBook(lines);
    expect(parts.map((p) => p.invoiceFlag)).toEqual([1, 0]);
    expect(parts.map((p) => p.lines.length)).toEqual([2, 2]);
    expect(mixesBooks(lines)).toBe(true);
  });

  it('từng sổ chưa cân thì không tách, bút toán không mang cờ', () => {
    const lines = [line(100, 0, 1), line(0, 100, 0)];
    expect(splitByBook(lines)).toEqual([{ invoiceFlag: null, lines }]);
  });

  it('còn dòng chưa rõ cờ thì không tách', () => {
    const lines = [line(100, 0, 1), line(0, 100, null)];
    expect(splitByBook(lines)).toEqual([{ invoiceFlag: null, lines }]);
    expect(bookOf(lines)).toBeNull();
  });
});
