import type { PostingLine } from '../contracts/posting-flow-core.contract';

/** Diễn giải của dòng do hệ thống tự sinh để cân từng sổ. */
export const BOOK_TRANSFER_DESCRIPTION = 'Chuyển giữa sổ';

const cents = (v: number): number => Math.round(v * 100);

/**
 * Cân từng sổ (chi nhánh, cờ hóa đơn Y) của một bút toán đã cân tổng: cặp nào lệch Nợ − Có thì thêm
 * một dòng vào TK trung gian "Chuyển giữa sổ" cùng chi nhánh và Y. TK trung gian có tổng bằng 0.
 *
 * Không đụng bút toán khi: không có TK trung gian, có dòng chưa xác định chi nhánh hoặc Y, tổng không cân,
 * hoặc mọi sổ đã cân (bút toán cũ giữ nguyên chữ ký dòng).
 *
 * Ví dụ: khách không lấy HĐ trả 3tr vào TK sổ tài chính của ĐT
 * (Nợ 1121 ĐT/Y1, Có 131 ĐT/Y0) → thêm Có 1388 ĐT/Y1 và Nợ 1388 ĐT/Y0.
 */
export function balanceBooks(
  lines: PostingLine[],
  bookTransferAccountId: string | null | undefined,
): PostingLine[] {
  if (!bookTransferAccountId || !lines.length) return lines;
  // Thiếu chi nhánh hoặc cờ Y thì chưa biết sổ của dòng: để kế toán phân chi nhánh rồi mới cân.
  if (lines.some((l) => l.invoiceFlag == null || !l.branchId)) return lines;
  const total = lines.reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0);
  if (total !== 0) return lines;

  const books = new Map<
    string,
    { branchId: string | null; invoiceFlag: number; net: number }
  >();
  for (const line of lines) {
    const branchId = line.branchId ?? null;
    const key = `${branchId ?? ''}|${line.invoiceFlag}`;
    const book = books.get(key) ?? {
      branchId,
      invoiceFlag: line.invoiceFlag as number,
      net: 0,
    };
    book.net += cents(line.debit) - cents(line.credit);
    books.set(key, book);
  }
  const transfers: PostingLine[] = [];
  for (const book of books.values()) {
    if (book.net === 0) continue;
    const amount = Math.abs(book.net) / 100;
    transfers.push({
      accountId: bookTransferAccountId,
      debit: book.net < 0 ? amount : 0,
      credit: book.net > 0 ? amount : 0,
      description: BOOK_TRANSFER_DESCRIPTION,
      branchId: book.branchId,
      invoiceFlag: book.invoiceFlag,
    });
  }
  return transfers.length ? [...lines, ...transfers] : lines;
}
