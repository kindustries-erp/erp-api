/**
 * resync-garage-payable-costs.ts
 *
 * Dựng lại nợ gốc của sổ nợ garage để phải trả dùng chi phí V2 (chiết khấu TK521 không phải chi phí).
 * Chỉ chạy `GarageDebtLedgerProjector.projectCase` của app: KHÔNG chia lại phân bổ thu chi (đó là việc
 * của `resync-garage-receivable-allocations.ts`). So MỌI dòng nợ trước và sau; phát sinh dòng nợ mới
 * (chưa có phân bổ) thì không cho ghi.
 *
 * Mặc định DRY-RUN (một transaction SERIALIZABLE rồi ROLLBACK). Ghi thật cần `--apply` và
 * `--expect-cases=<số vụ đổi lấy từ dry-run>`; DB production cần thêm `--confirm=<tên DB>`.
 * Trước khi COMMIT ghi file dòng cũ vào `backups/`. Env tường minh (load-script-env.ts):
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/resync-garage-payable-costs.ts .env
 * Tham số: `--cases=<so_chung_tu,...>`, `--out=<file json báo cáo>`.
 */
import { mkdirSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import type { DataSource } from 'typeorm';
import {
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import { GarageDebtLedgerProjector } from '../../debts-garage/services/garage-debt-ledger.projector';
import { GarageDebtOriginService } from '../../debts-garage/services/garage-debt-origin.service';
import {
  GARAGE_DEBT_BASELINE_DATE as BASELINE,
  SUPPLIER_CASE_CONDITIONS,
} from '../../debts-garage/helpers/garage-debt-sql.helper';
import {
  DebtChange,
  DebtSnapshotRow,
  diffDebtRows,
  liveBalance,
} from '../helpers/payable-resync.diff';

const argv = process.argv.slice(2);
const argValue = (name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** Mọi vụ đã có dòng sổ nợ, cộng vụ đã kết thúc từ ngày mốc (có thể cần tạo dòng mới). */
const TARGET_SQL = `
SELECT c.id::text AS id, c.so_chung_tu AS code, c.account_key AS account
FROM kgara_cases c
WHERE (
    EXISTS (SELECT 1 FROM debts_garage d WHERE d.case_id = c.id AND d.is_deleted = false)
    OR (${SUPPLIER_CASE_CONDITIONS.join(' AND ')} AND c.ngay_hoan_thanh_cong_viec >= $1)
  )
  AND ($2::text IS NULL OR c.so_chung_tu = ANY (string_to_array($2, ',')))
ORDER BY c.so_chung_tu, c.id`;

const DEBTS_SQL = `
SELECT direction, party_type, party_code, original_amount, settled_amount, balance_amount,
       status, excluded, TO_CHAR(due_base_date, 'YYYY-MM-DD') AS due_base_date,
       branch_id::text AS branch_id
FROM debts_garage WHERE case_id::text = $1 AND is_deleted = false
ORDER BY direction, party_type`;

const RAW_SQL = `
SELECT to_jsonb(d) AS debt,
       (SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.created_at, a.id), '[]'::jsonb)
          FROM debt_allocations_garage a WHERE a.debt_id = d.id) AS allocations
FROM debts_garage d WHERE d.case_id::text = $1 ORDER BY d.id`;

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
  console.log(`MODE: ${guard.message}\n`);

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
    const debtsOf = async (id: string) =>
      (await m.query(DEBTS_SQL, [id])) as DebtSnapshotRow[];
    const rawOf = async (id: string) =>
      (await m.query(RAW_SQL, [id])) as { allocations: unknown[] }[];
    const countAllocations = (rows: { allocations: unknown[] }[]) =>
      rows.reduce((s, r) => s + r.allocations.length, 0);

    const reports: CaseReport[] = [];
    const oldRows: unknown[] = [];
    const totals = { before: [0, 0], after: [0, 0] };
    for (const t of targets) {
      const before = await debtsOf(t.id);
      const rawBefore = await rawOf(t.id);
      await ledger.projectCase(m, t.id);
      const after = await debtsOf(t.id);
      const allocationsBefore = countAllocations(rawBefore);
      const allocationsAfter = countAllocations(await rawOf(t.id));
      ['RECEIVABLE', 'PAYABLE'].forEach((direction, i) => {
        totals.before[i] += liveBalance(before, direction, BASELINE);
        totals.after[i] += liveBalance(after, direction, BASELINE);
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
          Dòng: `${c.direction}/${c.partyType}`,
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
        `${label} còn lại (từ ${BASELINE}): ${fmt(totals.before[i])} → ${fmt(totals.after[i])}`,
      ),
    );
    console.log(
      `Dòng phân bổ thêm: ${reports.reduce((s, r) => s + r.allocationsAfter - r.allocationsBefore, 0)}`,
    );
    const out = argValue('out');
    if (out) writeJson(resolve(out), { db, totals, reports });

    if (!guard.allowed) {
      await qr.rollbackTransaction();
      console.log('\nROLLED_BACK: dry-run, không có thay đổi nào được ghi.');
      return;
    }
    const created = reports.filter((r) => r.changes.some((c) => !c.before));
    if (created.length) {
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
