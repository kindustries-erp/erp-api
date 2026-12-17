/**
 * Bộ số tiền và cảnh báo được LƯU trên `cases_garage`. Một hàm duy nhất cho projector và backfill.
 */
import type { CaseStatus } from '../entities/case-garage.enums';
import {
  CaseGrossProfitSource,
  RawPayload,
  resolveCollection,
  resolveReceivable,
  resolveSyncedResult,
  toAmount,
} from './case-money.rules';
import { getCaseCommissions } from './case-commission.rules';
import {
  CaseDataWarning,
  CaseWarningLine,
  resolveDataWarnings,
} from './case-warnings.rules';

export interface CaseAmountsInput {
  /** Status đang hiệu lực ở v2 (kể cả khi đã sửa đè). */
  status: CaseStatus;
  raw: RawPayload;
  grossProfit: CaseGrossProfitSource | null | undefined;
  /** Dòng hạng mục còn hiệu lực. */
  lines: readonly CaseWarningLine[];
  /** Tổng cấn trừ RECEIPT trên ERP. */
  receipts: number;
  /** Tổng phải thu đã sửa đè ở v2; có thì còn phải thu tính theo số này. */
  overriddenTotal?: unknown;
  /** Ngày hoàn thành đang hiệu lực ở v2. */
  completedAt?: Date | string | null;
}

export interface CaseStoredAmounts {
  totalAmountWithTax: string | null;
  paidAmount: string;
  outstandingAmount: string | null;
  revenue: string | null;
  cost: string | null;
  profit: string | null;
  /** HH chung đã cộng vào `cost`. */
  kgaraCommissionAmount: string;
}

const money = (v: number | null): string | null =>
  v === null ? null : v.toFixed(2);

export function resolveStoredAmounts(input: CaseAmountsInput): {
  amounts: CaseStoredAmounts;
  dataWarnings: CaseDataWarning[];
} {
  const { totalWithTax } = resolveReceivable(input.raw);
  const result = resolveSyncedResult(
    input.status,
    input.raw,
    input.grossProfit,
  );
  const collection = resolveCollection(
    input.status,
    toAmount(input.overriddenTotal) ?? totalWithTax,
    input.receipts,
  );
  return {
    amounts: {
      totalAmountWithTax: money(totalWithTax),
      paidAmount: collection.paid.toFixed(2),
      outstandingAmount: money(collection.outstanding),
      revenue: money(result.revenue),
      cost: money(result.cost),
      profit: money(result.profit),
      kgaraCommissionAmount: getCaseCommissions(
        input.status,
        input.raw ?? null,
      ).general.toFixed(2),
    },
    dataWarnings: resolveDataWarnings(input),
  };
}
