import { summarizeJournal } from '../../cases-garage/rules/case-money.rules';
import type {
  ReconcileMismatch,
  ReconcileRow,
} from './garage-debts-reconcile.compare';

/**
 * Phân loại chỗ lệch của đối soát công nợ garage (V1, v2, sổ nợ):
 * - sổ nợ khác v2 là lỗi (`LEDGER_DIFFERS_FROM_V2`): sổ nợ được dựng theo quy tắc v2;
 * - V1 khác v2 được giải thích khi đúng nguyên nhân đã biết, không thì `UNEXPLAINED`.
 *
 * Nguyên nhân V1 ↔ v2 (phải trả):
 * - `DISCOUNT_TK521`: V1 lấy chi phí lãi gộp gồm chiết khấu TK521, v2 không tính chiết khấu là chi phí
 *   (chênh chi phí đúng bằng chiết khấu);
 * - `V2_COST_OVERRIDE`: chi phí đã sửa đè ở v2;
 * - `FOLLOWS_COST`: chênh đã chi hoặc còn phải trả chỉ là hệ quả của chênh chi phí đã giải thích: còn phải
 *   trả = max(0, chi phí − đã chi) ở cả hai bên; đã chi lệch khi v2 không còn phải trả (chi phí 0 nên vụ
 *   không vào danh sách) hoặc khi phiếu đã tách hoa hồng (phần "chi vượt NCC" tính theo chi phí của từng
 *   bên), và không vượt chênh chi phí.
 */
export const RECONCILE_CAUSES = [
  'DISCOUNT_TK521',
  'GENERAL_COMMISSION',
  'V2_COST_OVERRIDE',
  'FOLLOWS_COST',
  'UNEXPLAINED',
] as const;
export type ReconcileCause = (typeof RECONCILE_CAUSES)[number];

/** Số nguồn của một vụ, đọc độc lập với ba bên đối soát. */
export interface ReconcileCaseSource {
  /** Chiết khấu TK521 trên bút toán lãi gộp. */
  discount: number;
  /** v2 đang dùng chi phí sửa đè. */
  costOverride: boolean;
  /** Sổ nợ có dòng hoa hồng (môi giới, giám định viên) còn hiệu lực. */
  commissionLines: boolean;
}

export interface ClassifiedMismatch {
  mismatch: ReconcileMismatch;
  cause: ReconcileCause;
}

export interface ReconcileClassification {
  /** Sổ nợ khác v2. */
  ledger: ReconcileMismatch[];
  /** V1 khác v2, kèm nguyên nhân. */
  v1: ClassifiedMismatch[];
}

const EPSILON = 0.005;
const num = (v: unknown): number =>
  v === null || v === undefined ? 0 : Number(v);
const same = (a: number, b: number) => Math.abs(a - b) <= EPSILON;

function costCause(
  row: ReconcileRow,
  src: ReconcileCaseSource | undefined,
): ReconcileCause {
  if (!src) return 'UNEXPLAINED';
  const diff = num(row.v1_cost) - num(row.v2_cost);
  if (src.costOverride) return 'V2_COST_OVERRIDE';
  return src.discount > 0 && same(diff, src.discount)
    ? 'DISCOUNT_TK521'
    : 'UNEXPLAINED';
}

function followsCost(
  field: string,
  row: ReconcileRow,
  src: ReconcileCaseSource | undefined,
): boolean {
  const cost = { v1: num(row.v1_cost), v2: num(row.v2_cost) };
  const paid = { v1: num(row.v1_paid), v2: num(row.v2_paid) };
  if (field === 'bal') {
    return (['v1', 'v2'] as const).every((s) =>
      same(num(row[`${s}_bal`]), Math.max(0, cost[s] - paid[s])),
    );
  }
  if (field === 'paid') {
    if (same(cost.v2, 0) && same(paid.v2, 0)) return true;
    return (
      !!src?.commissionLines &&
      Math.abs(paid.v1 - paid.v2) <= Math.abs(cost.v1 - cost.v2) + EPSILON
    );
  }
  return false;
}

/** Tách lệch sổ nợ ↔ v2 và phân loại lệch V1 ↔ v2 của phần phải trả. */
export function classifyPayableMismatches(
  mismatches: ReconcileMismatch[],
  rows: ReadonlyMap<string, ReconcileRow>,
  sources: ReadonlyMap<string, ReconcileCaseSource>,
): ReconcileClassification {
  const result: ReconcileClassification = { ledger: [], v1: [] };
  for (const m of mismatches) {
    if (!same(m.values.v2, m.values.led)) result.ledger.push(m);
    if (same(m.values.v1, m.values.v2)) continue;
    const row = rows.get(m.caseId);
    const src = sources.get(m.caseId);
    if (!row) {
      result.v1.push({ mismatch: m, cause: 'UNEXPLAINED' });
      continue;
    }
    const caseCost = costCause(row, src);
    let cause: ReconcileCause = caseCost;
    if (m.field !== 'cost') {
      cause =
        caseCost !== 'UNEXPLAINED' && followsCost(m.field, row, src)
          ? 'FOLLOWS_COST'
          : 'UNEXPLAINED';
    }
    result.v1.push({ mismatch: m, cause });
  }
  return result;
}

/**
 * Phải thu: V1 ↔ v2 chỉ lệch được giải thích khi đúng bằng HH chung của vụ (v2 trừ HH khỏi phải thu khách,
 * V1 giữ số của KGara); còn lại là `UNEXPLAINED`.
 */
export function classifyReceivableMismatches(
  mismatches: ReconcileMismatch[],
  generalCommission: ReadonlyMap<string, number> = new Map(),
): ReconcileClassification {
  return {
    ledger: mismatches.filter((m) => !same(m.values.v2, m.values.led)),
    v1: mismatches
      .filter((m) => !same(m.values.v1, m.values.v2))
      .map((mismatch) => {
        const hh = generalCommission.get(mismatch.caseId) ?? 0;
        const cause: ReconcileCause =
          hh > 0 &&
          same(
            mismatch.values.v1 - mismatch.values.v2,
            Math.min(hh, mismatch.values.v1),
          )
            ? 'GENERAL_COMMISSION'
            : 'UNEXPLAINED';
        return { mismatch, cause };
      }),
  };
}

/** Dòng của `RECONCILE_CASE_SOURCES_SQL` → số nguồn. */
export function toReconcileCaseSource(r: {
  journal_items: unknown;
  cost_override: boolean | null;
  commission_lines: boolean | null;
}): ReconcileCaseSource {
  return {
    discount: summarizeJournal(r.journal_items)?.discount ?? 0,
    costOverride: !!r.cost_override,
    commissionLines: !!r.commission_lines,
  };
}
