/**
 * Hàm thuần cho bước `ledger`, khôi phục sổ nợ và `verify` của `fix-garage-commission`.
 * - Ảnh chụp sổ nợ một vụ = mọi dòng `debts_garage` (kể cả xóa mềm) kèm phân bổ (`LEDGER_RAW_SQL`).
 *   Băm ảnh chụp sau bước `ledger` để khi khôi phục chỉ đè vụ chưa phát sinh gì mới.
 * - Bất biến hoa hồng trên sổ nợ (AC-5, AC-6, AC-12, D11).
 */
import { createHash } from 'crypto';

export interface LedgerSnapshotRow {
  debt: Record<string, unknown>;
  allocations: Record<string, unknown>[];
}

/** Băm ổn định: jsonb của Postgres đã sắp khóa, `LEDGER_RAW_SQL` sắp dòng theo id và thời điểm. */
export const hashLedgerSnapshot = (rows: LedgerSnapshotRow[]): string =>
  createHash('sha256').update(JSON.stringify(rows)).digest('hex');

export interface LedgerBackupCase {
  caseId: string;
  code: string;
  before: LedgerSnapshotRow[];
  afterHash: string;
}

export interface RestorePlan {
  restorable: LedgerBackupCase[];
  /** Vụ đã đổi sau bước `ledger` (phiếu mới, phân bổ tay...): không đè. */
  changed: LedgerBackupCase[];
}

export function planLedgerRestore(
  backup: LedgerBackupCase[],
  currentHash: (caseId: string) => string,
): RestorePlan {
  const plan: RestorePlan = { restorable: [], changed: [] };
  for (const c of backup) {
    (currentHash(c.caseId) === c.afterHash
      ? plan.restorable
      : plan.changed
    ).push(c);
  }
  return plan;
}

const TOLERANCE = 1;

export interface CommissionLedgerFacts {
  code: string;
  completedOn: string | null;
  /** Hoa hồng trên phiếu theo loại sổ nợ. */
  dues: { BROKER: number; ASSESSOR: number; GENERAL: number };
  /** Dòng nợ hoa hồng còn hiệu lực theo loại: gốc và đã trả. */
  lines: Partial<
    Record<'BROKER' | 'ASSESSOR', { original: number; settled: number }>
  >;
  /** Phiếu chi 6.1/6.2 đã chi và khoản `OUTSIDE` theo loại. */
  added: { BROKER: number; ASSESSOR: number };
  /** Khoản `WITHIN_PAID` theo loại. */
  within: { BROKER: number; ASSESSOR: number; GENERAL: number };
  /** Khoản ghi nhận còn hiệu lực theo loại (mọi nguồn). */
  settlementTotals: { BROKER: number; ASSESSOR: number; GENERAL: number };
  hasAutoSplit: boolean;
  /** Tổng còn phải trả mọi dòng PAYABLE còn hiệu lực. */
  payableBalance: number;
}

export type LedgerViolation =
  | 'LINE_BEFORE_BASELINE'
  | 'SETTLEMENT_BEFORE_BASELINE'
  | 'LINE_NOT_DUE'
  | 'LINE_SETTLED_OVER'
  | 'LINE_SETTLED_UNDER'
  | 'SETTLEMENT_OVER_DUE'
  | 'AUTO_SPLIT_STILL_OWED';

/**
 * Bất biến của một vụ sau `ledger`:
 * - trước mốc: không dòng hoa hồng, không khoản ghi nhận (D11);
 * - dòng hoa hồng có gốc đúng số trên phiếu (AC-5);
 * - đã trả của dòng = min(gốc, WITHIN + phiếu 6.x + OUTSIDE); thấp hơn chỉ hợp lệ khi tiền chi thường không đủ
 *   để chuyển WITHIN (báo `LINE_SETTLED_UNDER` để xem) (AC-6);
 * - khoản ghi nhận không vượt hoa hồng; vụ tự tách thì sổ nợ không còn phải trả (AC-12).
 */
export function commissionLedgerViolations(
  f: CommissionLedgerFacts,
  baseline: string,
): LedgerViolation[] {
  const out: LedgerViolation[] = [];
  const before = !f.completedOn || f.completedOn < baseline;
  const kinds = ['BROKER', 'ASSESSOR'] as const;
  if (before && kinds.some((k) => f.lines[k])) out.push('LINE_BEFORE_BASELINE');
  if (before && Object.values(f.settlementTotals).some((v) => v > 0)) {
    out.push('SETTLEMENT_BEFORE_BASELINE');
  }
  for (const k of kinds) {
    const line = f.lines[k];
    if (!line) continue;
    if (Math.abs(line.original - f.dues[k]) > TOLERANCE) {
      out.push('LINE_NOT_DUE');
    }
    const expected = Math.min(line.original, f.within[k] + f.added[k]);
    if (line.settled > expected + TOLERANCE) out.push('LINE_SETTLED_OVER');
    else if (line.settled < expected - TOLERANCE) {
      out.push('LINE_SETTLED_UNDER');
    }
  }
  for (const k of [...kinds, 'GENERAL'] as const) {
    if (f.settlementTotals[k] > f.dues[k] + TOLERANCE) {
      out.push('SETTLEMENT_OVER_DUE');
    }
  }
  if (f.hasAutoSplit && f.payableBalance > TOLERANCE) {
    out.push('AUTO_SPLIT_STILL_OWED');
  }
  return [...new Set(out)];
}
