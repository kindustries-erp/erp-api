import type {
  PostingInvoiceFlag,
  PostingLine,
} from '../contracts/posting-flow-core.contract';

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

/** Phần dòng của một sổ. `invoiceFlag` null: chưa tách được, cả bút toán nằm chung. */
export interface PostingBookPart {
  invoiceFlag: PostingInvoiceFlag | null;
  lines: PostingLine[];
}

/** Sổ chung của các dòng: cờ hóa đơn duy nhất, null khi có dòng chưa rõ cờ hoặc trộn hai sổ. */
export function bookOf(
  lines: readonly PostingLine[],
): PostingInvoiceFlag | null {
  const first = lines[0]?.invoiceFlag;
  if (first !== 0 && first !== 1) return null;
  return lines.every((l) => l.invoiceFlag === first) ? first : null;
}

/** Có dòng ở cả sổ có hóa đơn lẫn sổ không hóa đơn. */
export const mixesBooks = (lines: readonly PostingLine[]): boolean =>
  lines.some((l) => l.invoiceFlag === 0) &&
  lines.some((l) => l.invoiceFlag === 1);

/**
 * Tách dòng của một chứng từ thành từng sổ (có hóa đơn trước, không hóa đơn sau): mỗi phần thành một bút toán.
 * Chỉ tách khi mọi dòng đã rõ cờ và từng sổ tự cân (đã qua `balanceBooks`); không thì trả một phần
 * `invoiceFlag` null để bút toán nằm chung như trước.
 */
export function splitByBook(lines: PostingLine[]): PostingBookPart[] {
  const whole = [{ invoiceFlag: bookOf(lines), lines }];
  if (!mixesBooks(lines) || lines.some((l) => l.invoiceFlag == null)) {
    return whole;
  }
  const parts = ([1, 0] as const).map((invoiceFlag) => ({
    invoiceFlag,
    lines: lines.filter((l) => l.invoiceFlag === invoiceFlag),
  }));
  const balanced = parts.every(
    (p) =>
      p.lines.reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0) === 0,
  );
  return balanced ? parts : whole;
}
