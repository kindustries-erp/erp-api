/**
 * Phân loại hoa hồng theo đơn của dữ liệu cũ (D11, D12). Hàm thuần, không DB.
 *
 * Mỗi vụ việc, mỗi loại hoa hồng có tiền:
 * - Hoàn thành trước mốc (D11): `BEFORE_BASELINE`. Từ mốc mà bị loại khỏi công nợ hoặc báo cáo: `EXCLUDED`.
 * - Phiếu chi 6.1/6.2/6.3 và khoản đã ghi nhận đủ số hoa hồng: `DONE`.
 * - HH giám định viên, môi giới: chi thường + phiếu chi hoa hồng đủ chi phí phải trả, dòng nợ không phải
 *   hoa hồng trên sổ đã hết, NCC không trả dư → `AUTO_SPLIT` (khoản `WITHIN_PAID`, tổng đã trả không đổi).
 * - Còn lại vào danh sách kiểm (`REVIEW`) kèm lý do. HH chung không nằm trong công nợ cũ nên luôn vào đây.
 * Vụ có NCC trả dư thêm một dòng `SUPPLIER_OVERPAID` chỉ để xem.
 */
import { toMoney } from '@/v2/core/debts-core';
import type {
  CommissionSettlementMethod,
  CommissionSettlementSource,
  CommissionSettlementType,
} from '../entities/commission-settlement-garage.entity';

export const SPLIT_TOLERANCE = 1;

export const SPLIT_KINDS: ReadonlyArray<{
  type: CommissionSettlementType;
  due: keyof LegacyCommissionDues;
  voucherContent: string;
}> = [
  { type: 'BROKER', due: 'broker', voucherContent: '6.1. HH môi giới' },
  {
    type: 'ASSESSOR',
    due: 'assessor',
    voucherContent: '6.2. HH giám định viên',
  },
  { type: 'GENERAL', due: 'general', voucherContent: '6.3. HH chung' },
];

export interface LegacyCommissionDues {
  general: number;
  assessor: number;
  broker: number;
}

export interface LegacySplitCase {
  caseId: string;
  code: string;
  plate: string | null;
  /** YYYY-MM-DD; null khi chưa có ngày hoàn thành. */
  completedOn: string | null;
  excluded: boolean;
  dues: LegacyCommissionDues;
  /** Chi phí phải trả (không gồm HH chung). */
  payableCost: number;
  /** Tổng cấn trừ PAYMENT (tiền chi thường). */
  regularPaid: number;
  /** Phiếu chi hoa hồng đã chi theo nội dung (6.1, 6.2, 6.3). */
  commissionVouchers: Record<string, number>;
  settlements: ReadonlyArray<{
    type: CommissionSettlementType;
    method: CommissionSettlementMethod;
    source: CommissionSettlementSource;
    amount: number;
  }>;
  /** Số dòng phải trả còn hiệu lực trên sổ nợ, không tính dòng hoa hồng. */
  ledgerLines: number;
  /** Số còn phải trả của các dòng đó. */
  ledgerBalance: number;
}

export type SplitStatus =
  | 'EXCLUDED'
  | 'BEFORE_BASELINE'
  | 'DONE'
  | 'AUTO_SPLIT'
  | 'REVIEW';

export type ReviewReason =
  | 'GENERAL_UNKNOWN'
  | 'UNPAID'
  | 'PARTIAL'
  | 'NO_LEDGER'
  | 'LEDGER_OPEN'
  | 'SUPPLIER_OVERPAID'
  | 'REGULAR_SHORT';

export interface SplitDecision {
  caseId: string;
  code: string;
  plate: string | null;
  completedOn: string | null;
  /** Null ở dòng `SUPPLIER_OVERPAID` (thuộc cả vụ, không thuộc loại hoa hồng nào). */
  type: CommissionSettlementType | null;
  status: SplitStatus;
  reason: ReviewReason | null;
  due: number;
  /** Đã trả qua phiếu chi đúng loại và khoản đã ghi nhận. */
  settled: number;
  /** Phần còn lại; với `AUTO_SPLIT` là số sẽ ghi `WITHIN_PAID`. */
  remaining: number;
  payableCost: number;
  regularPaid: number;
  commissionVoucherPaid: number;
  ledgerBalance: number;
  /** Phần đã chi vượt chi phí phải trả (chỉ ở dòng `SUPPLIER_OVERPAID`). */
  overpaid: number;
}

const near = (a: number, b: number) => Math.abs(a - b) <= SPLIT_TOLERANCE;

const sumVouchers = (c: LegacySplitCase, types: CommissionSettlementType[]) =>
  toMoney(
    SPLIT_KINDS.filter((k) => types.includes(k.type)).reduce(
      (s, k) => s + (c.commissionVouchers[k.voucherContent] ?? 0),
      0,
    ),
  );

function settledOf(c: LegacySplitCase, type: CommissionSettlementType) {
  const kind = SPLIT_KINDS.find((k) => k.type === type)!;
  const fromSettlements = c.settlements
    .filter((s) => s.type === type)
    .reduce((s, x) => s + x.amount, 0);
  return toMoney(
    (c.commissionVouchers[kind.voucherContent] ?? 0) + fromSettlements,
  );
}

export function classifyLegacyCommissionCase(
  c: LegacySplitCase,
  baseline: string,
): SplitDecision[] {
  const payableVouchers = sumVouchers(c, ['BROKER', 'ASSESSOR']);
  const totalPaid = toMoney(c.regularPaid + payableVouchers);
  const overpaid = toMoney(totalPaid - c.payableCost);
  const base = {
    caseId: c.caseId,
    code: c.code,
    plate: c.plate,
    completedOn: c.completedOn,
    payableCost: c.payableCost,
    regularPaid: c.regularPaid,
    ledgerBalance: c.ledgerBalance,
    overpaid: 0,
  };
  const caseStatus: SplitStatus | null =
    !c.completedOn || c.completedOn < baseline
      ? 'BEFORE_BASELINE'
      : c.excluded
        ? 'EXCLUDED'
        : null;
  const fullyPaid = totalPaid >= c.payableCost - SPLIT_TOLERANCE;
  const supplierOverpaid = !caseStatus && overpaid > SPLIT_TOLERANCE;
  /** Tiền chi thường còn có thể chứa hoa hồng: phần vượt phần NCC (chi phí trừ hai loại hoa hồng). */
  let regularRoom = toMoney(
    c.regularPaid - (c.payableCost - c.dues.broker - c.dues.assessor),
  );

  const decisions: SplitDecision[] = [];
  for (const kind of SPLIT_KINDS) {
    const due = toMoney(c.dues[kind.due]);
    if (due <= 0) continue;
    const settled = Math.min(due, settledOf(c, kind.type));
    const remaining = toMoney(due - settled);
    const row = {
      ...base,
      type: kind.type,
      due,
      settled,
      remaining,
      commissionVoucherPaid: toMoney(
        c.commissionVouchers[kind.voucherContent] ?? 0,
      ),
    };
    const push = (status: SplitStatus, reason: ReviewReason | null = null) =>
      decisions.push({ ...row, status, reason });

    if (caseStatus) push(caseStatus);
    else if (near(remaining, 0) || remaining < 0) push('DONE');
    else if (kind.type === 'GENERAL') push('REVIEW', 'GENERAL_UNKNOWN');
    else if (totalPaid <= SPLIT_TOLERANCE) push('REVIEW', 'UNPAID');
    else if (!fullyPaid) push('REVIEW', 'PARTIAL');
    else if (c.ledgerLines === 0) push('REVIEW', 'NO_LEDGER');
    else if (c.ledgerBalance > SPLIT_TOLERANCE) push('REVIEW', 'LEDGER_OPEN');
    else if (supplierOverpaid) push('REVIEW', 'SUPPLIER_OVERPAID');
    else if (regularRoom < remaining - SPLIT_TOLERANCE)
      push('REVIEW', 'REGULAR_SHORT');
    else {
      regularRoom = toMoney(regularRoom - remaining);
      push('AUTO_SPLIT');
    }
  }

  if (supplierOverpaid && decisions.length) {
    decisions.push({
      ...base,
      type: null,
      status: 'REVIEW',
      reason: 'SUPPLIER_OVERPAID',
      due: 0,
      settled: 0,
      remaining: 0,
      commissionVoucherPaid: payableVouchers,
      overpaid,
    });
  }
  return decisions;
}

export interface SplitSummaryRow {
  status: SplitStatus;
  type: CommissionSettlementType | 'CASE';
  cases: number;
  amount: number;
}

/** Bảng số theo (trạng thái, loại): số vụ và tổng tiền hoa hồng (dòng vụ việc: tổng chi dư). */
export function summarizeSplit(decisions: SplitDecision[]): SplitSummaryRow[] {
  const map = new Map<string, SplitSummaryRow & { ids: Set<string> }>();
  for (const d of decisions) {
    const type = d.type ?? 'CASE';
    const key = `${d.status}|${type}`;
    const row = map.get(key) ?? {
      status: d.status,
      type,
      cases: 0,
      amount: 0,
      ids: new Set<string>(),
    };
    row.ids.add(d.caseId);
    row.cases = row.ids.size;
    row.amount = toMoney(row.amount + (d.type ? d.due : d.overpaid));
    map.set(key, row);
  }
  return [...map.values()].map(({ ids: _ids, ...r }) => r);
}

/** Khoản sẽ ghi vào `commission_settlements_garage` (bỏ loại đã có khoản `AUTO_SPLIT`). */
export function autoSplitInserts(
  decisions: SplitDecision[],
  existing: ReadonlySet<string>,
): { caseId: string; type: CommissionSettlementType; amount: number }[] {
  return decisions
    .filter((d) => d.status === 'AUTO_SPLIT' && d.type)
    .filter((d) => !existing.has(`${d.caseId}|${d.type}`))
    .map((d) => ({ caseId: d.caseId, type: d.type!, amount: d.remaining }));
}
