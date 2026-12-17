/**
 * resync-garage-payable-costs.ts
 *
 * Dựng lại nợ gốc của sổ nợ garage để phải trả dùng chi phí V2 (chiết khấu TK521 không phải chi phí)
 * và tách phải trả theo NCC thật (vật tư kho + mỗi NCC gia công TK 331 một dòng).
 * Mặc định chỉ chạy `GarageDebtLedgerProjector.projectCase`; phát sinh dòng nợ mới thì không cho ghi.
 * `--with-allocations`: chạy `GarageAllocationSyncService.syncCase` để chia lại tiền chi V1 vào các dòng
 * NCC (vật tư kho trước, phần dư sang NCC gia công bằng dòng đảo + phân bổ mới). Tổng đã trả, đã thu
 * phải giữ nguyên; lệch thì không cho ghi. So MỌI dòng nợ trước và sau.
 *
 * Mặc định DRY-RUN (một transaction SERIALIZABLE rồi ROLLBACK). Ghi thật cần `--apply` và
 * `--expect-cases=<số vụ đổi lấy từ dry-run>`; DB production cần thêm `--confirm=<tên DB>`.
 * Trước khi COMMIT ghi file dòng cũ vào `backups/`. Env tường minh (load-script-env.ts):
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modul./scripts/resync-garage-payable-costs.ts .env
 * Tham số: `--cases=<so_chung_tu,...>`, `--out=<file json báo cáo>`, `--with-allocations`.
 */
import { mkdirSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import type { DataSource } from 'typeorm';
import {
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import { GarageDebtLedgerProjector } from '../services/garage-debt-ledger.projector';
import { GarageDebtOriginService } from '../services/garage-debt-origin.service';
import { GarageVoucherAllocationService } from '../services/garage-voucher-allocation.service';
import { GarageVoucherCaseSplitService } from '../services/garage-voucher-case-split.service';
import { GarageDebtSettlementService } from '../services/garage-debt-settlement.service';
import { GarageAllocationSyncService } from '../services/garage-allocation-sync.service';
import { GARAGE_DEBT_BASELINE_DATE as BASELINE } from '../helpers/garage-debt-sql.helper';
import {
  LEDGER_DEBTS_SQL as DEBTS_SQL,
  LEDGER_RAW_SQL as RAW_SQL,
  LEDGER_TARGET_SQL as TARGET_SQL,
} from '../helpers/garage-ledger-resync.sql';
import {
  DebtChange,
  DebtSnapshotRow,
  diffDebtRows,
  liveBalance,
  liveSettled,
} from '../helpers/payable-resync.diff';

const argv = process.argv.slice(2);
const argValue = (name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const withAllocations = argv.includes('--with-allocations');

interface CaseReport {
  caseId: string;
  code: string;
  account: string;
  changes: DebtChange[];
  allocationsBefore: number;
  allocationsAfter: number;
}

const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const amount = (
  r: DebtSnapshotRow | null,
  f: 'original_amount' | 'settled_amount' | 'balance_amount',
) => (r && r.status !== 'VOID' ? fmt(Number(r[f])) : '-');

function writeJson(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2));
}

async function main(): Promise<void> {
  const scriptEnv = resolveScriptEnv({ argv });
  if (!scriptEnv.explicit) {
    throw new Error(
      'Chỉ định file env tường minh: .env.<tenant>-<stage> | --env=<file> | --target=<tenant>-<stage>',
    );
  }
  const guard = getWriteGuard(scriptEnv, argv);
  const expected = argValue('expect-cases');
  if (guard.allowed && expected === undefined) {
    throw new Error('Ghi thật cần --expect-cases=<số vụ đổi lấy từ dry-run>.');
  }
  console.log(`ENV : ${scriptEnv.envSource}`);
  console.log(
    `DB  : ${scriptEnv.dbLabel}${scriptEnv.isProduction ? ' [PRODUCTION]' : ''}`,
  );
  console.log(`MODE: ${guard.message}`);
  console.log(
    `PHÂN BỔ: ${withAllocations ? 'chia lại tiền chi V1 theo dòng NCC' : 'không đụng'}\n`,
  );

  // Nạp sau khi env đã được resolve, để DataSource đọc đúng DATABASE_URL.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  const qr = ds.createQueryRunner();
  await qr.connect();
  await qr.startTransaction('SERIALIZABLE');
  try {
    const m = qr.manager;
    const [{ db }] = (await m.query('SELECT current_database() AS db')) as {
      db: string;
    }[];
    console.log(`current_database() = ${db}`);
    const targets = (await m.query(TARGET_SQL, [
      BASELINE,
      argValue('cases') ?? null,
    ])) as { id: string; code: string; account: string }[];
    console.log(`Vụ được đồng bộ lại: ${targets.length}`);

    const ledger = new GarageDebtLedgerProjector(new GarageDebtOriginService());
    const settlement = new GarageDebtSettlementService();
    const sync = new GarageAllocationSyncService(
      ledger,
      settlement,
      new GarageVoucherAllocationService(
        settlement,
        ledger,
        new GarageVoucherCaseSplitService(),
      ),
    );
    const rebuild = (id: string) =>
      withAllocations ? sync.syncCase(m, id) : ledger.projectCase(m, id);
    const debtsOf = async (id: string) =>
      (await m.query(DEBTS_SQL, [id])) as DebtSnapshotRow[];
    const rawOf = async (id: string) =>
      (await m.query(RAW_SQL, [id])) as { allocations: unknown[] }[];
    const countAllocations = (rows: { allocations: unknown[] }[]) =>
      rows.reduce((s, r) => s + r.allocations.length, 0);

    const reports: CaseReport[] = [];
    const oldRows: unknown[] = [];
    const totals = { before: [0, 0], after: [0, 0] };
    const settled = { before: [0, 0], after: [0, 0] };
    for (const t of targets) {
      const before = await debtsOf(t.id);
      const rawBefore = await rawOf(t.id);
      await rebuild(t.id);
      const after = await debtsOf(t.id);
      const allocationsBefore = countAllocations(rawBefore);
      const allocationsAfter = countAllocations(await rawOf(t.id));
      ['RECEIVABLE', 'PAYABLE'].forEach((direction, i) => {
        totals.before[i] += liveBalance(before, direction, BASELINE);
        totals.after[i] += liveBalance(after, direction, BASELINE);
        settled.before[i] += liveSettled(before, direction);
        settled.after[i] += liveSettled(after, direction);
      });
      const changes = diffDebtRows(before, after);
      if (!changes.length && allocationsBefore === allocationsAfter) continue;
      oldRows.push({ caseId: t.id, code: t.code, rows: rawBefore });
      reports.push({
        caseId: t.id,
        code: t.code,
        account: t.account,
        changes,
        allocationsBefore,
        allocationsAfter,
      });
    }

    console.log(`Vụ đổi: ${reports.length}`);
    console.log(
      `Vụ phát sinh dòng nợ mới: ${reports.filter((r) => r.changes.some((c) => !c.before)).length}\n`,
    );
    console.table(
      reports.flatMap((r) =>
        r.changes.map((c) => ({
          Vụ: r.code,
          TK: r.account,
          Dòng: `${c.direction}/${c.partyType}${c.partyKey ? `/${c.partyKey}` : ''}`,
          'Gốc cũ': amount(c.before, 'original_amount'),
          'Gốc mới': amount(c.after, 'original_amount'),
          'Đã trả cũ': amount(c.before, 'settled_amount'),
          'Đã trả mới': amount(c.after, 'settled_amount'),
          'Còn cũ': amount(c.before, 'balance_amount'),
          'Còn mới': amount(c.after, 'balance_amount'),
          'Cột đổi': c.fields.join(','),
        })),
      ),
    );
    ['PHẢI THU', 'PHẢI TRẢ'].forEach((label, i) =>
      console.log(
        `${label} còn lại (từ ${BASELINE}): ${fmt(totals.before[i])} → ${fmt(totals.after[i])}; đã thu/trả: ${fmt(settled.before[i])} → ${fmt(settled.after[i])}`,
      ),
    );
    const settledDrift = settled.before.some(
      (v, i) => Math.abs(v - settled.after[i]) > 1,
    );
    console.log(
      `Dòng phân bổ thêm: ${reports.reduce((s, r) => s + r.allocationsAfter - r.allocationsBefore, 0)}`,
    );
    const out = argValue('out');
    if (out) writeJson(resolve(out), { db, totals, settled, reports });

    if (!guard.allowed) {
      await qr.rollbackTransaction();
      console.log('\nROLLED_BACK: dry-run, không có thay đổi nào được ghi.');
      return;
    }
    if (settledDrift) {
      throw new Error(
        'Tổng đã thu/đã trả đổi sau khi đồng bộ; đã hủy, không ghi.',
      );
    }
    const created = reports.filter((r) => r.changes.some((c) => !c.before));
    if (created.length && !withAllocations) {
      throw new Error(
        `Phát sinh dòng nợ mới ở ${created.map((r) => r.code).join(', ')}; cần đồng bộ cả phân bổ, đã hủy, không ghi.`,
      );
    }
    if (Number(expected) !== reports.length) {
      throw new Error(
        `Số vụ đổi (${reports.length}) khác --expect-cases=${expected}; đã hủy, không ghi.`,
      );
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = resolve(`backups/garage-payable-old-rows-${stamp}.json`);
    writeJson(file, { db, cases: oldRows });
    console.log(`Dòng cũ: ${file}`);
    await qr.commitTransaction();
    console.log('\nĐã ghi (một transaction).');
  } catch (err) {
    if (qr.isTransactionActive) await qr.rollbackTransaction();
    throw err;
  } finally {
    await qr.release();
    await ds.destroy();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
