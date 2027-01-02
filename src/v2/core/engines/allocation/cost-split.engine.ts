export interface AllocationShare {
  branchId: string;
  expenseAccountId: string | null;
  percent: number;
}

export interface CostSplit {
  branchId: string;
  expenseAccountId: string;
  amount: number;
}

/** Tổng tỷ lệ phải đúng 100%; mỗi cặp chi nhánh và tài khoản chỉ một dòng. */
export function allocationError(shares: AllocationShare[]): string | null {
  if (!shares.length) return null;
  const total = shares.reduce((s, x) => s + Math.round(x.percent * 1000), 0);
  if (total !== 100_000) return 'Tổng tỷ lệ chia chi phí phải bằng 100%';
  const keys = shares.map((s) => `${s.branchId}|${s.expenseAccountId ?? ''}`);
  return new Set(keys).size === keys.length
    ? null
    : 'Mỗi chi nhánh và tài khoản chi phí chỉ khai một dòng';
}

/** Chia số trích theo tỷ lệ, dòng cuối nhận phần lẻ. Không khai tỷ lệ thì dồn hết về chi nhánh của thẻ. */
export function splitCost(
  amount: number,
  own: { branchId: string; expenseAccountId: string },
  shares: AllocationShare[],
): CostSplit[] {
  if (!shares.length) return [{ ...own, amount }];
  let left = Math.round(amount * 100);
  const total = left;
  return shares
    .map((share, i) => {
      const part =
        i === shares.length - 1
          ? left
          : Math.min(left, Math.round((total * share.percent) / 10_000) * 100);
      left -= part;
      return {
        branchId: share.branchId,
        expenseAccountId: share.expenseAccountId ?? own.expenseAccountId,
        amount: part / 100,
      };
    })
    .filter((s) => s.amount > 0);
}
