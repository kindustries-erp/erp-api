/**
 * Dữ liệu cho bước `verify` (chỉ SELECT): mỗi vụ hoàn thành có hoa hồng, có dòng nợ hoa hồng hoặc có khoản
 * ghi nhận. Ánh xạ sang `CommissionLedgerFacts` (`legacy-commission-ledger.plan.ts`).
 */
import type { CommissionLedgerFacts } from './legacy-commission-ledger.plan';
import { RAW_KEYS, rawAmount } from './legacy-commission-split.source';

const ACTIVE_LINES = `FROM debts_garage d WHERE d.case_id = k.id AND d.direction = 'PAYABLE' AND d.status <> 'VOID' AND d.is_deleted = false`;
const SETTLED = `FROM commission_settlements_garage cs WHERE cs.case_id = k.id AND cs.is_deleted = false`;
const PAID_VOUCHERS = (content: string) =>
  `COALESCE((SELECT SUM(cv.amount) FROM kgara_cashflow_vouchers cv WHERE cv.case_id = k.id AND cv.voucher_type = 'PAYMENT' AND cv.payment_status = 'PAID' AND cv.payment_content = '${content}'), 0)`;

export const LEDGER_VERIFY_SQL = `
SELECT * FROM (
  SELECT k.so_chung_tu AS code, TO_CHAR(k.ngay_hoan_thanh_cong_viec, 'YYYY-MM-DD') AS completed_on,
    jsonb_exists(COALESCE(c.overrides, '{}'::jsonb), 'cost') AS cost_overridden,
    ${rawAmount(RAW_KEYS.broker)} AS broker, ${rawAmount(RAW_KEYS.assessor)} AS assessor,
    ${rawAmount(RAW_KEYS.general)} AS general,
    COALESCE((SELECT jsonb_object_agg(d.party_type, jsonb_build_object('original', d.original_amount, 'settled', d.settled_amount))
      ${ACTIVE_LINES} AND d.party_type LIKE 'COMMISSION\\_%'), '{}'::jsonb) AS lines,
    ${PAID_VOUCHERS('6.1. HH môi giới')} AS voucher_broker,
    ${PAID_VOUCHERS('6.2. HH giám định viên')} AS voucher_assessor,
    COALESCE((SELECT jsonb_object_agg(x.key, x.total) FROM (SELECT cs.commission_type || '|' || cs.method AS key, SUM(cs.amount) AS total
      ${SETTLED} GROUP BY 1) x), '{}'::jsonb) AS settlements,
    EXISTS (SELECT 1 ${SETTLED} AND cs.source = 'AUTO_SPLIT') AS has_auto_split,
    COALESCE((SELECT SUM(d.balance_amount) ${ACTIVE_LINES}), 0) AS payable_balance
  FROM kgara_cases k JOIN cases_garage c ON c.id = k.id
  WHERE k.tinh_trang_dich_vu = 3 AND k.kgara_deleted_at IS NULL
    AND c.status = 'COMPLETED' AND c.is_deleted = false
) x
WHERE x.broker > 0 OR x.assessor > 0 OR x.general > 0 OR x.lines <> '{}'::jsonb OR x.settlements <> '{}'::jsonb
ORDER BY x.code`;

type Row = Record<string, any>;
const num = (v: unknown) => Number(v ?? 0) || 0;

export function toLedgerFacts(r: Row): CommissionLedgerFacts {
  const zero = r.cost_overridden === true;
  const due = (v: unknown) => (zero ? 0 : num(v));
  const s = (r.settlements ?? {}) as Record<string, unknown>;
  const sum = (type: string, method?: string) =>
    Object.entries(s)
      .filter(
        ([k]) =>
          k.startsWith(`${type}|`) && (!method || k.endsWith(`|${method}`)),
      )
      .reduce((t, [, v]) => t + num(v), 0);
  const line = (party: string) => {
    const l = (r.lines ?? {})[party];
    return l
      ? { original: num(l.original), settled: num(l.settled) }
      : undefined;
  };
  const lines: CommissionLedgerFacts['lines'] = {};
  const broker = line('COMMISSION_BROKER');
  const assessor = line('COMMISSION_ASSESSOR');
  if (broker) lines.BROKER = broker;
  if (assessor) lines.ASSESSOR = assessor;
  return {
    code: r.code,
    completedOn: r.completed_on ?? null,
    dues: {
      BROKER: due(r.broker),
      ASSESSOR: due(r.assessor),
      GENERAL: due(r.general),
    },
    lines,
    added: {
      BROKER: num(r.voucher_broker) + sum('BROKER', 'OUTSIDE'),
      ASSESSOR: num(r.voucher_assessor) + sum('ASSESSOR', 'OUTSIDE'),
    },
    within: {
      BROKER: sum('BROKER', 'WITHIN_PAID'),
      ASSESSOR: sum('ASSESSOR', 'WITHIN_PAID'),
      GENERAL: sum('GENERAL', 'WITHIN_PAID'),
    },
    settlementTotals: {
      BROKER: sum('BROKER'),
      ASSESSOR: sum('ASSESSOR'),
      GENERAL: sum('GENERAL'),
    },
    hasAutoSplit: r.has_auto_split === true,
    payableBalance: num(r.payable_balance),
  };
}
