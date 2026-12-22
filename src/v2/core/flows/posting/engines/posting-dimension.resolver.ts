import type { PostingLine } from '../contracts/posting-flow-core.contract';

/** Bảng tra tài khoản con theo chiều, do module sổ nạp từ danh mục tài khoản. */
export interface PostingDimensionLookup {
  /** Tài khoản gốc đã tách (không hạch toán thẳng). */
  splitBaseIds: ReadonlySet<string>;
  /** `postingDimensionKey(gốc, chi nhánh, Y)` → tài khoản con đang dùng. */
  childIdByKey: ReadonlyMap<string, string>;
  /** Tài khoản con → tài khoản gốc (kể cả con đã ngừng dùng). */
  baseIdByChild: ReadonlyMap<string, string>;
}

export interface PostingDimensionResult {
  lines: PostingLine[];
  /** Có dòng ở tài khoản đã tách nhưng không tìm được tài khoản con. */
  missing: boolean;
}

export const postingDimensionKey = (
  baseAccountId: string,
  branchId: string,
  invoiceFlag: number,
): string => `${baseAccountId}|${branchId}|${invoiceFlag}`;

export const EMPTY_DIMENSION_LOOKUP: PostingDimensionLookup = {
  splitBaseIds: new Set(),
  childIdByKey: new Map(),
  baseIdByChild: new Map(),
};

/** Đưa dòng về tài khoản gốc (để gộp và chia lại chi nhánh). */
export function toBaseAccounts(
  lines: readonly PostingLine[],
  lookup: PostingDimensionLookup,
): PostingLine[] {
  return lines.map((l) => ({
    ...l,
    accountId: lookup.baseIdByChild.get(l.accountId) ?? l.accountId,
  }));
}

/**
 * Hàm thuần: dòng đã có chi nhánh và cờ hóa đơn → đổi tài khoản gốc đã tách
 * sang tài khoản con `(gốc, chi nhánh, Y)`. Tài khoản không tách giữ nguyên.
 * Thiếu chi nhánh, thiếu cờ hoặc chưa sinh tài khoản con: giữ tài khoản gốc và báo `missing`.
 */
export function resolveDimensionAccounts(
  lines: readonly PostingLine[],
  lookup: PostingDimensionLookup,
): PostingDimensionResult {
  let missing = false;
  const resolved = toBaseAccounts(lines, lookup).map((line) => {
    if (!lookup.splitBaseIds.has(line.accountId)) return line;
    const childId =
      line.branchId && line.invoiceFlag != null
        ? lookup.childIdByKey.get(
            postingDimensionKey(
              line.accountId,
              line.branchId,
              line.invoiceFlag,
            ),
          )
        : undefined;
    if (!childId) {
      missing = true;
      return line;
    }
    return { ...line, accountId: childId };
  });
  return { lines: resolved, missing };
}
