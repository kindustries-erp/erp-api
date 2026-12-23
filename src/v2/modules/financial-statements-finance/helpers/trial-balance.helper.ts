import { round2 } from './statement-math.helper';

/** Một dòng của `TRIAL_BALANCE_SQL`. */
export interface TrialBalanceAccountRow {
  accountId: string;
  accountCode: string;
  accountName: string;
  baseCode: string;
  baseName: string;
  accountType: string | null;
  /** Số dư đầu kỳ, dư Nợ dương. */
  opening: number;
  debit: number;
  credit: number;
}

/** Số dư tách hai bên như mẫu S06-DN: dư Nợ, dư Có (một bên luôn bằng 0). */
export interface TrialBalanceAmounts {
  openingDebit: number;
  openingCredit: number;
  debit: number;
  credit: number;
  closingDebit: number;
  closingCredit: number;
}

export interface TrialBalanceLine extends TrialBalanceAmounts {
  accountCode: string;
  accountName: string;
  accountType: string | null;
  /** TK con (theo chi nhánh và sổ) gộp vào TK gốc này; trống khi TK không tách. */
  children: (TrialBalanceAmounts & {
    accountId: string;
    accountCode: string;
    accountName: string;
  })[];
}

export interface TrialBalance {
  lines: TrialBalanceLine[];
  totals: TrialBalanceAmounts;
  /** Tổng phát sinh Nợ = Có và tổng dư Nợ = dư Có. */
  balanced: boolean;
}

const split = (
  opening: number,
  debit: number,
  credit: number,
): TrialBalanceAmounts => {
  const closing = round2(opening + debit - credit);
  return {
    openingDebit: opening > 0 ? round2(opening) : 0,
    openingCredit: opening < 0 ? round2(-opening) : 0,
    debit: round2(debit),
    credit: round2(credit),
    closingDebit: closing > 0 ? closing : 0,
    closingCredit: closing < 0 ? round2(-closing) : 0,
  };
};

const sumAmounts = (
  items: readonly TrialBalanceAmounts[],
): TrialBalanceAmounts => {
  const keys: (keyof TrialBalanceAmounts)[] = [
    'openingDebit',
    'openingCredit',
    'debit',
    'credit',
    'closingDebit',
    'closingCredit',
  ];
  return Object.fromEntries(
    keys.map((k) => [k, round2(items.reduce((s, i) => s + i[k], 0))]),
  ) as unknown as TrialBalanceAmounts;
};

/**
 * Gộp TK chi tiết lên TK gốc. Số dư của TK gốc tính trên số ròng của các con (như sổ cái TK gốc),
 * nên tổng dư Nợ và dư Có vẫn cân khi mọi bút toán cân.
 */
export function buildTrialBalance(
  rows: readonly TrialBalanceAccountRow[],
): TrialBalance {
  const groups = new Map<string, TrialBalanceAccountRow[]>();
  for (const row of rows) {
    const list = groups.get(row.baseCode) ?? [];
    list.push(row);
    groups.set(row.baseCode, list);
  }
  const lines: TrialBalanceLine[] = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([baseCode, list]) => {
      const sum = (k: 'opening' | 'debit' | 'credit') =>
        list.reduce((s, r) => s + (Number(r[k]) || 0), 0);
      const children = list
        .filter((r) => r.accountCode !== baseCode)
        .map((r) => ({
          accountId: r.accountId,
          accountCode: r.accountCode,
          accountName: r.accountName,
          ...split(
            Number(r.opening) || 0,
            Number(r.debit) || 0,
            Number(r.credit) || 0,
          ),
        }));
      return {
        accountCode: baseCode,
        accountName: list[0].baseName,
        accountType: list[0].accountType,
        ...split(sum('opening'), sum('debit'), sum('credit')),
        children,
      };
    });
  const totals = sumAmounts(lines);
  const balanced =
    totals.debit === totals.credit &&
    round2(totals.openingDebit - totals.openingCredit) === 0 &&
    round2(totals.closingDebit - totals.closingCredit) === 0;
  return { lines, totals, balanced };
}
