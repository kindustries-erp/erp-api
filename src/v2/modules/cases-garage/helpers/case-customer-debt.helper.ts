import { CaseStatus } from '../entities/case-garage.enums';
import { debtAgeDays } from '../rules/case-money.rules';
import {
  type CaseReceivableLedger,
  resolveLedgerCollection,
} from '../rules/case-receivable-ledger.rules';

/** Một phiếu của khách, đủ để tính thẻ tổng. */
export interface CustomerDebtCase {
  status: CaseStatus;
  completedAt: Date | null;
  totalAmountWithTax: number | string | null;
  excludeFromDebt: boolean | null;
  excludeFromReports: boolean | null;
  receipts: number;
  ledger?: CaseReceivableLedger;
}

export interface CustomerDebtAging {
  days0To30: number;
  days31To60: number;
  days61To90: number;
  daysOver90: number;
  /** Còn nợ của phiếu thiếu ngày hoàn thành. */
  unknownAge: number;
}

export interface CustomerDebtSummary {
  /** Số phiếu được tính vào thẻ. */
  caseCount: number;
  totalReceivable: number;
  collected: number;
  outstanding: number;
  maxAgeDays: number | null;
  /** Phần trăm, một chữ số thập phân; null khi tổng phải thu bằng 0. */
  recoveryRate: number | null;
  aging: CustomerDebtAging;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Thẻ tính phiếu hoàn thành không bị loại khỏi công nợ và báo cáo. */
export const countsTowardCustomerDebt = (
  c: Pick<
    CustomerDebtCase,
    'status' | 'excludeFromDebt' | 'excludeFromReports'
  >,
): boolean =>
  c.status === CaseStatus.COMPLETED &&
  c.excludeFromDebt !== true &&
  c.excludeFromReports !== true;

function agingBucket(days: number | null): keyof CustomerDebtAging {
  if (days === null) return 'unknownAge';
  if (days <= 30) return 'days0To30';
  if (days <= 60) return 'days31To60';
  if (days <= 90) return 'days61To90';
  return 'daysOver90';
}

export function summarizeCustomerDebt(
  cases: CustomerDebtCase[],
  now: Date,
): CustomerDebtSummary {
  const aging: CustomerDebtAging = {
    days0To30: 0,
    days31To60: 0,
    days61To90: 0,
    daysOver90: 0,
    unknownAge: 0,
  };
  let caseCount = 0;
  let total = 0;
  let collected = 0;
  let outstanding = 0;
  let maxAgeDays: number | null = null;
  for (const c of cases) {
    if (!countsTowardCustomerDebt(c)) continue;
    const amount = Number(c.totalAmountWithTax ?? 0);
    const collection = resolveLedgerCollection(
      c.status,
      amount,
      c.receipts,
      c.ledger,
    );
    const owed = collection.outstanding ?? 0;
    caseCount += 1;
    total = round2(total + amount);
    collected = round2(collected + collection.paid);
    if (owed <= 0) continue;
    outstanding = round2(outstanding + owed);
    const days = debtAgeDays(c.status, c.completedAt, owed, now);
    const bucket = agingBucket(days);
    aging[bucket] = round2(aging[bucket] + owed);
    if (days !== null) maxAgeDays = Math.max(maxAgeDays ?? 0, days);
  }
  return {
    caseCount,
    totalReceivable: total,
    collected,
    outstanding,
    maxAgeDays,
    recoveryRate:
      total > 0
        ? Math.round(((total - outstanding) / total) * 1000) / 10
        : null,
    aging,
  };
}
