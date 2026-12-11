/**
 * fix-garage-commission-ledger.ts — bước `ledger`: dựng lại sổ nợ garage theo quy tắc hoa hồng mới.
 *
 * Mỗi vụ (đã có dòng nợ, hoặc kết thúc từ mốc) chạy `LegacyAllocationSyncService.syncCase` của app: dựng nợ gốc
 * (dòng NCC, `COMMISSION_BROKER`, `COMMISSION_ASSESSOR` theo D7, D11) rồi đưa phân bổ LEGACY về đúng cấn trừ
 * V1, phiếu chi 6.1/6.2 và khoản ghi nhận `commission_settlements_garage` (`WITHIN_PAID` rút từ tiền chi thường).
 * Khác `resync-garage-payable-costs.ts`: được phép tạo dòng nợ mới và chia lại phân bổ.
 *
 * DRY-RUN chạy thật trong transaction SERIALIZABLE rồi ROLLBACK. Ghi: `--apply --confirm=<tên DB>
 * --expect-cases=<n> --expect-payable=<còn phải trả sau>`. Trước COMMIT ghi `ledger-old-rows-<db>.json` (mọi
 * dòng nợ, phân bổ cũ và hash sau) vào `--out-dir`; khôi phục bằng `fix-garage-commission-ledger-restore.ts`.
 * Dry-run còn tự kiểm khôi phục: đưa mọi vụ đã đổi về ảnh chụp cũ trong cùng transaction rồi so hash.
 * Tham số: `--cases=<so_chung_tu,...>`.
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { GARAGE_DEBT_BASELINE_DATE as BASELINE } from '../../debts-garage/helpers/garage-debt-sql.helper';
import { GarageDebtLedgerProjector } from '../../debts-garage/services/garage-debt-ledger.projector';
import { GarageDebtOriginService } from '../../debts-garage/services/garage-debt-origin.service';
import { GarageDebtSettlementService } from '../../debts-garage/services/garage-debt-settlement.service';
import {
  argValue,
  assertExpectations,
} from '../helpers/fix-garage-commission.guard';
import {
  LEDGER_DEBTS_SQL,
  LEDGER_RAW_SQL,
  LEDGER_TARGET_SQL,
} from '../helpers/garage-ledger-resync.sql';
import {
  commissionLedgerViolations,
  hashLedgerSnapshot,
  type LedgerBackupCase,
  type LedgerSnapshotRow,
} from '../helpers/legacy-commission-ledger.plan';
import {
  type DebtChange,
  type DebtSnapshotRow,
  diffDebtRows,
  liveBalance,
} from '../helpers/payable-resync.diff';
import {
  LEDGER_VERIFY_SQL,
  toLedgerFacts,
} from '../helpers/legacy-commission-verify.source';
import { LegacyAllocationSyncService } from '../legacy/legacy-allocation-sync.service';
import { restoreLedgerCase } from './fix-garage-commission.ledger-io';
import { runCommissionFixStep } from './fix-garage-commission.session';

const fmt = (n: number) =>
  n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const amount = (r: DebtSnapshotRow | null, f: keyof DebtSnapshotRow) =>
  r && r.status !== 'VOID' ? fmt(Number(r[f])) : '-';
const countAllocations = (rows: LedgerSnapshotRow[]) =>
  rows.reduce((s, r) => s + r.allocations.length, 0);

void runCommissionFixStep(
  'ledger',
  async (ctx) => {
    const sync = new LegacyAllocationSyncService(
      new GarageDebtLedgerProjector(new GarageDebtOriginService()),
      new GarageDebtSettlementService(),
    );
    const targets = await ctx.query<{ id: string; code: string }>(
      LEDGER_TARGET_SQL,
      [BASELINE, argValue(ctx.argv, 'cases') ?? null],
    );
    console.log(`Vụ được dựng lại: ${targets.length}`);

    const backup: LedgerBackupCase[] = [];
    const reports: {
      code: string;
      changes: DebtChange[];
      allocations: number;
    }[] = [];
    const totals = { before: [0, 0], after: [0, 0] };
    const commission = new Map<
      string,
      { lines: number; original: number; settled: number }
    >();
    for (const t of targets) {
      const debtsBefore = await ctx.query<DebtSnapshotRow>(LEDGER_DEBTS_SQL, [
        t.id,
      ]);
      const rawBefore = await ctx.query<LedgerSnapshotRow>(LEDGER_RAW_SQL, [
        t.id,
      ]);
      await sync.syncCase(ctx.manager, t.id);
      const debtsAfter = await ctx.query<DebtSnapshotRow>(LEDGER_DEBTS_SQL, [
        t.id,
      ]);
      const rawAfter = await ctx.query<LedgerSnapshotRow>(LEDGER_RAW_SQL, [
        t.id,
      ]);
      ['RECEIVABLE', 'PAYABLE'].forEach((direction, i) => {
        totals.before[i] += liveBalance(debtsBefore, direction, BASELINE);
        totals.after[i] += liveBalance(debtsAfter, direction, BASELINE);
      });
      for (const d of debtsAfter) {
        if (!d.party_type.startsWith('COMMISSION_') || d.status === 'VOID')
          continue;
        const c = commission.get(d.party_type) ?? {
          lines: 0,
          original: 0,
          settled: 0,
        };
        c.lines += 1;
        c.original += Number(d.original_amount);
        c.settled += Number(d.settled_amount);
        commission.set(d.party_type, c);
      }
      const changes = diffDebtRows(debtsBefore, debtsAfter);
      const added = countAllocations(rawAfter) - countAllocations(rawBefore);
      if (
        !changes.length &&
        !added &&
        hashLedgerSnapshot(rawBefore) === hashLedgerSnapshot(rawAfter)
      ) {
        continue;
      }
      backup.push({
        caseId: t.id,
        code: t.code,
        before: rawBefore,
        afterHash: hashLedgerSnapshot(rawAfter),
      });
      reports.push({ code: t.code, changes, allocations: added });
    }

    console.table(
      reports.flatMap((r) =>
        r.changes.map((c) => ({
          Vụ: r.code,
          Dòng: `${c.direction}/${c.partyType}`,
          'Gốc cũ': amount(c.before, 'original_amount'),
          'Gốc mới': amount(c.after, 'original_amount'),
          'Đã trả cũ': amount(c.before, 'settled_amount'),
          'Đã trả mới': amount(c.after, 'settled_amount'),
          'Còn mới': amount(c.after, 'balance_amount'),
        })),
      ),
    );
    console.log('Dòng hoa hồng sau khi dựng:');
    console.table(
      [...commission].map(([party, c]) => ({
        Loại: party,
        'Số dòng': c.lines,
        Gốc: fmt(c.original),
        'Đã trả': fmt(c.settled),
        Còn: fmt(c.original - c.settled),
      })),
    );
    ['PHẢI THU', 'PHẢI TRẢ'].forEach((label, i) =>
      console.log(
        `${label} còn lại (từ ${BASELINE}): ${fmt(totals.before[i])} → ${fmt(totals.after[i])}`,
      ),
    );
    const payable = Math.round(totals.after[1] * 100) / 100;
    console.log(
      `Vụ đổi: ${reports.length}. Phân bổ thêm (ròng): ${reports.reduce((s, r) => s + r.allocations, 0)}.`,
    );
    console.log(
      `Cờ ghi: --expect-cases=${reports.length} --expect-payable=${payable}`,
    );

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outDir = resolve(
      argValue(ctx.argv, 'out-dir') ??
        join('backups', 'garage-commission', `${ctx.db}-${stamp}`),
    );
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      join(outDir, 'ledger-report.json'),
      JSON.stringify(
        { database: ctx.db, write: ctx.mode.write, totals, reports },
        null,
        2,
      ),
    );
    const violations = new Map<string, number>();
    for (const f of (await ctx.query(LEDGER_VERIFY_SQL)).map(toLedgerFacts)) {
      for (const v of commissionLedgerViolations(f, BASELINE)) {
        violations.set(v, (violations.get(v) ?? 0) + 1);
      }
    }
    console.log(
      'Bất biến hoa hồng sau khi dựng:',
      Object.fromEntries(violations),
    );
    if (!ctx.mode.write) {
      // Tự kiểm đường khôi phục: trong transaction sẽ ROLLBACK, đưa mọi vụ đã đổi về ảnh chụp cũ.
      for (const c of backup) await restoreLedgerCase(ctx, c);
      console.log(
        `Tự kiểm khôi phục: ${backup.length}/${backup.length} vụ về đúng ảnh chụp cũ (trong transaction thử).`,
      );
      return;
    }
    assertExpectations(ctx.argv, { cases: reports.length, payable });
    const file = join(outDir, `ledger-old-rows-${ctx.db}.json`);
    writeFileSync(file, JSON.stringify({ database: ctx.db, cases: backup }));
    console.log(`Dòng nợ cũ: ${file}`);
  },
  { simulate: true },
);
