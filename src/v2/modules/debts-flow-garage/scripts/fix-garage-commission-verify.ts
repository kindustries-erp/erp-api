/**
 * fix-garage-commission-verify.ts — bước `verify`, phần hoa hồng (chỉ đọc). Kiểm bất biến hoa hồng trên sổ nợ
 * cho từng vụ (`commissionLedgerViolations`) và in bảng phân loại còn lại của dữ liệu cũ. In `VIOLATIONS <n>`
 * (không tính `LINE_SETTLED_UNDER`, chỉ để xem) và thoát 1 khi n > 0. Script một cửa chạy thêm
 * `check-cases-garage-invariants.ts` và `reconcile-garage-debts-ledger.ts`.
 */
import { GARAGE_DEBT_BASELINE_DATE as BASELINE } from '../../debts-garage/helpers/garage-debt-sql.helper';
import {
  commissionLedgerViolations,
  type LedgerViolation,
} from '../helpers/legacy-commission-ledger.plan';
import {
  classifyLegacyCommissionCase,
  summarizeSplit,
} from '../helpers/legacy-commission-split.plan';
import {
  LEGACY_SPLIT_CASES_SQL,
  toLegacySplitCase,
} from '../helpers/legacy-commission-split.source';
import {
  LEDGER_VERIFY_SQL,
  toLedgerFacts,
} from '../helpers/legacy-commission-verify.source';
import { runCommissionFixStep } from './fix-garage-commission.session';

const INFO_ONLY: ReadonlyArray<LedgerViolation> = ['LINE_SETTLED_UNDER'];
let failed = false;

void runCommissionFixStep(
  'verify',
  async (ctx) => {
    const facts = (await ctx.query(LEDGER_VERIFY_SQL)).map(toLedgerFacts);
    const rows = facts.flatMap((f) =>
      commissionLedgerViolations(f, BASELINE).map((v) => ({ f, v })),
    );
    const counts = new Map<string, number>();
    rows.forEach(({ v }) => counts.set(v, (counts.get(v) ?? 0) + 1));
    console.log(`Vụ được kiểm: ${facts.length}.`);
    console.log('Theo loại:', Object.fromEntries(counts));
    if (rows.length) {
      console.table(
        rows.slice(0, 80).map(({ f, v }) => ({
          Vụ: f.code,
          'Vi phạm': v,
          'HH môi giới': f.dues.BROKER,
          'Dòng MG gốc/đã trả': f.lines.BROKER
            ? `${f.lines.BROKER.original}/${f.lines.BROKER.settled}`
            : '-',
          'Còn phải trả': f.payableBalance,
        })),
      );
    }
    const decisions = (await ctx.query(LEGACY_SPLIT_CASES_SQL))
      .map(toLegacySplitCase)
      .flatMap((c) => classifyLegacyCommissionCase(c, BASELINE));
    console.log('Phân loại dữ liệu cũ hiện tại:');
    console.table(summarizeSplit(decisions));
    const violations = rows.filter(({ v }) => !INFO_ONLY.includes(v)).length;
    console.log(`VIOLATIONS ${violations}`);
    failed = violations > 0;
  },
  { readOnly: true },
).then(() => {
  if (failed) process.exit(1);
});
