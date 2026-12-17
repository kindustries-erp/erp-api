import {
  applyProjection,
  isLineDeleted,
  type OverrideMap,
} from './case-override.helper';
import {
  indexKgaraRawLines,
  kgaraRawLineToQuoteFields,
} from './kgara-case-line-quote.mapper';
import { kgaraRawToQuoteFields } from './kgara-case-quote.mapper';
import {
  CaseAmountsInput,
  resolveStoredAmounts,
} from '../rules/case-amounts.rules';

/** Thuộc tính entity → cột DB; backfill chỉ được ghi đúng các cột này. */
export const CASE_QUOTE_COLUMNS: Record<string, string> = {
  vatAmount: 'vat_amount',
  customerReceivableAmount: 'customer_receivable_amount',
  insurerReceivableAmount: 'insurer_receivable_amount',
  quoteDetail: 'quote_detail',
  totalAmountWithTax: 'total_amount_with_tax',
  paidAmount: 'paid_amount',
  outstandingAmount: 'outstanding_amount',
  revenue: 'revenue',
  cost: 'cost',
  profit: 'profit',
  kgaraCommissionAmount: 'kgara_commission_amount',
  dataWarnings: 'data_warnings',
};

export const LINE_QUOTE_COLUMNS: Record<string, string> = {
  printGroupName: 'print_group_name',
  isInsurance: 'is_insurance',
  insuranceApprovedAmount: 'insurance_approved_amount',
  totalCost: 'total_cost',
  costAllocationType: 'cost_allocation_type',
};

export interface QuoteBackfillPlan {
  patch: Record<string, unknown>;
  snapshot: Record<string, unknown>;
}

/** Đầu phiếu: field báo giá, bộ số tiền và cảnh báo, cùng hàm tính với projector. */
export function planCaseQuoteBackfill(
  input: Omit<CaseAmountsInput, 'overriddenTotal'>,
  storedTotal: unknown,
  overrides: OverrideMap,
): QuoteBackfillPlan {
  const { amounts, dataWarnings } = resolveStoredAmounts({
    ...input,
    overriddenTotal: overrides.totalAmountWithTax ? storedTotal : undefined,
  });
  const plan = applyProjection(
    { ...kgaraRawToQuoteFields(input.raw), ...amounts },
    overrides,
  );
  // Cảnh báo không phải giá trị nguồn để khôi phục nên không vào snapshot.
  return { ...plan, patch: { ...plan.patch, dataWarnings } };
}

/** JSON với khóa sắp xếp, để so `jsonb` không phụ thuộc thứ tự khóa. */
const stable = (v: unknown): string =>
  JSON.stringify(v ?? null, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x).sort(([a], [b]) => a.localeCompare(b)),
        )
      : x,
  );

const sameStored = (stored: unknown, next: unknown): boolean => {
  if (stored === null || stored === undefined) return (next ?? null) === null;
  if (next === null || next === undefined) return false;
  if (typeof next === 'object' || typeof stored === 'object') {
    return stable(stored) === stable(next);
  }
  const a = Number(stored);
  const b = Number(next);
  return Number.isFinite(a) && Number.isFinite(b)
    ? Math.abs(a - b) < 0.005
    : stored === next;
};

/** Thuộc tính sẽ đổi giá trị so với dòng đang lưu (khóa theo tên cột DB). */
export function changedProps(
  columns: Record<string, string>,
  stored: Record<string, unknown>,
  plan: QuoteBackfillPlan,
): string[] {
  return Object.entries(columns)
    .filter(
      ([prop, column]) =>
        prop in plan.patch && !sameStored(stored[column], plan.patch[prop]),
    )
    .map(([prop]) => prop);
}

/** Dòng đã xóa ở v2 (`_deleted`) chỉ cập nhật snapshot, giống projector. */
export function planLineQuoteBackfill(
  rawLines: ReturnType<typeof indexKgaraRawLines>,
  externalId: string,
  overrides: OverrideMap,
): QuoteBackfillPlan {
  const plan = applyProjection(
    { ...kgaraRawLineToQuoteFields(rawLines, externalId) },
    overrides,
  );
  return isLineDeleted(overrides) ? { ...plan, patch: {} } : plan;
}

/**
 * Câu UPDATE thô: không đụng `updated_at` và gộp (`||`) vào `source_snapshot` để giữ nguyên
 * các khóa snapshot khác.
 */
export function buildQuoteBackfillUpdate(
  table: 'cases_garage' | 'case_lines_garage',
  columns: Record<string, string>,
  id: string,
  plan: QuoteBackfillPlan,
): { sql: string; params: unknown[] } {
  const params: unknown[] = [id, JSON.stringify(plan.snapshot)];
  const sets = Object.entries(columns)
    .filter(([prop]) => prop in plan.patch)
    .map(([prop, column]) => {
      const value = plan.patch[prop];
      params.push(
        value !== null && typeof value === 'object'
          ? JSON.stringify(value)
          : value,
      );
      return `${column} = $${params.length}`;
    });
  sets.push(`source_snapshot = source_snapshot || $2::jsonb`);
  return {
    sql: `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1`,
    params,
  };
}
