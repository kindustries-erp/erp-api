import { splitBalancedLinesByBranch } from '@/common/utils/money-split.util';
import {
  balanceBooks,
  BOOK_TRANSFER_DESCRIPTION,
  isBalanced,
  mixesBooks,
  splitByBook,
} from '@/v2/core/flows/posting';
import type {
  PostingDraft,
  PostingLine,
  PostingPinnedDimension,
  PostingSource,
} from '@/v2/core/flows/posting';

/** Gán chi nhánh cho dòng; nhiều chi nhánh thì chia bình quân, mỗi chi nhánh vẫn cân. */
export function splitLinesByBranch(
  lines: PostingLine[],
  branchIds: string[],
): PostingLine[] {
  // Bút toán lệch thì không chia: chia sẽ làm rơi phần không ghép được cặp.
  if (branchIds.length <= 1 || !isBalanced(lines)) {
    return lines.map((l) => ({ ...l, branchId: branchIds[0] ?? null }));
  }
  return splitBalancedLinesByBranch(lines, branchIds.length).flatMap(
    (bucket, k) =>
      bucket.map((l) => ({
        accountId: l.accountId,
        debit: l.debit,
        credit: l.credit,
        description: l.description ?? '',
        branchId: branchIds[k],
        ...(l.invoiceFlag !== undefined ? { invoiceFlag: l.invoiceFlag } : {}),
        ...(l.partnerId ? { partnerId: l.partnerId } : {}),
      })),
  );
}

/**
 * Dòng của tài khoản ghim (vế tiền) nhận chi nhánh và cờ hóa đơn của danh mục thay vì theo chứng từ,
 * rồi gộp các phần đã chia chi nhánh về một dòng. Chạy sau `splitLinesByBranch`, trước khi chọn TK con.
 */
export function pinLineDimensions(
  lines: PostingLine[],
  pins: readonly PostingPinnedDimension[] = [],
): PostingLine[] {
  if (!pins.length) return lines;
  const byAccount = new Map(pins.map((p) => [p.accountId, p]));
  const merged = new Map<string, PostingLine>();
  const out: PostingLine[] = [];
  for (const line of lines) {
    const pin = byAccount.get(line.accountId);
    if (!pin) {
      out.push(line);
      continue;
    }
    const key = [line.accountId, line.debit > 0, line.description].join('|');
    const found = merged.get(key);
    if (found) {
      found.debit = Math.round((found.debit + line.debit) * 100) / 100;
      found.credit = Math.round((found.credit + line.credit) * 100) / 100;
      continue;
    }
    const pinned = {
      ...line,
      branchId: pin.branchId,
      invoiceFlag: pin.invoiceFlag,
    };
    merged.set(key, pinned);
    out.push(pinned);
  }
  return out;
}

/** Phần của nguồn quyết định chi nhánh và sổ của dòng (vế ghim, TK chuyển giữa sổ). */
export type BookDimensions = Pick<
  PostingSource,
  'pinnedDimensions' | 'bookTransferAccountId' | 'linesCarryBranch'
>;

/** Chia chi nhánh → ghim vế tiền → cân từng (chi nhánh, Y). Chạy trước khi chọn TK con. */
export const booksOf = (
  lines: PostingLine[],
  source: BookDimensions & { branchIds: string[] },
): PostingLine[] =>
  balanceBooks(
    pinLineDimensions(
      source.linesCarryBranch
        ? lines
        : splitLinesByBranch(lines, source.branchIds),
      source.pinnedDimensions,
    ),
    source.bookTransferAccountId,
  );

/**
 * Chia một bản nháp thành từng sổ, mỗi phần một bút toán tự cân. Nguồn không khai TK "Chuyển giữa sổ"
 * mà dòng lại nằm ở hai sổ thì dùng `fallbackTransferId` để cân rồi mới tách; vẫn không cân được từng sổ
 * (thiếu TK trung gian, dòng chưa rõ chi nhánh hoặc cờ) thì trả một phần chưa tách.
 */
export function partitionDraft(
  draft: PostingDraft,
  source: BookDimensions & { branchIds: string[] },
  fallbackTransferId: string | null = null,
): PostingDraft[] {
  let lines = booksOf(draft.lines, source);
  if (
    mixesBooks(lines) &&
    !source.bookTransferAccountId &&
    fallbackTransferId
  ) {
    lines = booksOf(draft.lines, {
      ...source,
      bookTransferAccountId: fallbackTransferId,
    });
  }
  return splitByBook(lines).map((part) => ({
    ...draft,
    lines: part.lines,
    invoiceFlag: part.invoiceFlag,
    booked: true,
  }));
}

/** Bỏ dòng chuyển giữa sổ do hệ thống sinh (đã về TK gốc) để tính lại. */
export const withoutBookTransfers = (
  lines: PostingLine[],
  bookTransferAccountId: string | null | undefined,
): PostingLine[] =>
  bookTransferAccountId
    ? lines.filter(
        (l) =>
          l.accountId !== bookTransferAccountId ||
          l.description !== BOOK_TRANSFER_DESCRIPTION,
      )
    : lines;

/** Gộp lại các dòng đã chia chi nhánh (cùng tài khoản, vế, diễn giải, cờ hóa đơn). */
export function mergeLines(lines: PostingLine[]): PostingLine[] {
  const merged = new Map<string, PostingLine>();
  for (const line of lines) {
    const key = [
      line.accountId,
      line.debit > 0,
      line.description,
      line.invoiceFlag ?? '',
      line.partnerId ?? '',
    ].join('|');
    const found = merged.get(key);
    if (!found) {
      merged.set(key, { ...line, branchId: null });
      continue;
    }
    found.debit = Math.round((found.debit + line.debit) * 100) / 100;
    found.credit = Math.round((found.credit + line.credit) * 100) / 100;
  }
  return [...merged.values()];
}

/** Chữ ký nội dung dòng để biết bút toán có thật sự đổi không. */
export const linesSignature = (lines: PostingLine[]): string =>
  lines
    .map((l) =>
      [
        l.accountId,
        Number(l.debit).toFixed(2),
        Number(l.credit).toFixed(2),
        l.branchId ?? '',
        l.invoiceFlag ?? '',
        l.partnerId ?? '',
        l.description,
      ].join('|'),
    )
    .sort()
    .join('\n');

export const totalDebit = (lines: PostingLine[]): number =>
  Math.round(lines.reduce((sum, l) => sum + Number(l.debit), 0) * 100) / 100;

/** `NKC-yyyymmdd`: nhật ký chung, theo ngày hạch toán. */
export const entryNoPrefix = (entryDate: string): string =>
  `NKC-${entryDate.slice(0, 10).replace(/-/g, '')}`;
