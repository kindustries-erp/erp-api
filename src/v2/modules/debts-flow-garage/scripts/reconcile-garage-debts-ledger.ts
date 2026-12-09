/**
 * reconcile-garage-debts-ledger.ts — CHỈ ĐỌC.
 *
 * Đối soát công nợ garage theo từng vụ việc giữa V1 (`/greenway`), v2 (`/api/v2/debts-garage`)
 * và sổ nợ `debts_garage`: phải thu (còn phải thu) và phải trả (chi phí, đã chi, còn phải trả).
 * Chạy trong transaction READ ONLY rồi ROLLBACK.
 * - `MISMATCH <n>`: số (vụ × chỉ tiêu) sổ nợ khác v2 (sổ nợ dựng theo quy tắc v2 nên phải bằng nhau).
 * - `UNEXPLAINED <m>`: số lệch V1 ↔ v2 không thuộc nguyên nhân đã biết (`garage-debts-reconcile.classify.ts`:
 *   chiết khấu TK521, chi phí sửa đè ở v2, hệ quả của chênh chi phí).
 * Exit code 1 khi n > 0 hoặc m > 0; 2 khi lỗi chạy.
 *
 * Env tường minh (load-script-env.ts), ví dụ:
 *   bun .../reconcile-garage-debts-ledger.ts --target=greenway-production
 * Tham số: `--from=YYYY-MM-DD` (mặc định mốc công nợ 2026-07-01), `--limit=<n>` số dòng lệch in ra (mặc định 50).
 */

import type { DataSource } from 'typeorm';
import { resolveScriptEnv } from '../../../../common/scripts/load-script-env';
import { GARAGE_DEBT_BASELINE_DATE } from '../../debts-garage/helpers/garage-debt-sql.helper';
import {
  classifyPayableMismatches,
  classifyReceivableMismatches,
  type ReconcileClassification,
  toReconcileCaseSource,
} from '../helpers/garage-debts-reconcile.classify';
import {
  reconcileRows,
  type ReconcileResult,
  type ReconcileRow,
} from '../helpers/garage-debts-reconcile.compare';
import {
  PAYABLE_RECONCILE_SQL,
  RECEIVABLE_RECONCILE_SQL,
  RECONCILE_CASE_SOURCES_SQL,
} from '../helpers/garage-debts-reconcile.sql';

const argv = process.argv.slice(2);
const argValue = (name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 2 });

function printSection(
  title: string,
  result: ReconcileResult,
  limit: number,
): void {
  console.log(`\n=== ${title} ===`);
  console.table(
    Object.entries(result.totals).map(([field, t]) => ({
      'Chỉ tiêu': field,
      V1: fmt(t.v1),
      v2: fmt(t.v2),
      'Sổ nợ': fmt(t.led),
    })),
  );
  console.log(`Lệch: ${result.mismatches.length} (vụ × chỉ tiêu)`);
  if (result.mismatches.length) {
    console.table(
      result.mismatches.slice(0, limit).map((m) => ({
        Vụ: m.code ?? m.caseId,
        'Chỉ tiêu': m.field,
        V1: fmt(m.values.v1),
        v2: fmt(m.values.v2),
        'Sổ nợ': fmt(m.values.led),
      })),
    );
  }
}

function printClassification(
  title: string,
  c: ReconcileClassification,
  limit: number,
): void {
  const counts = new Map<string, number>();
  c.v1.forEach((x) => counts.set(x.cause, (counts.get(x.cause) ?? 0) + 1));
  console.log(
    `${title}: sổ nợ ≠ v2 ${c.ledger.length}; V1 ≠ v2 theo nguyên nhân`,
    Object.fromEntries(counts),
  );
  const shown = [
    ...c.ledger.map((m) => ({ m, cause: 'LEDGER_DIFFERS_FROM_V2' })),
    ...c.v1
      .filter((x) => x.cause === 'UNEXPLAINED')
      .map((x) => ({ m: x.mismatch, cause: x.cause })),
  ];
  if (shown.length) {
    console.table(
      shown.slice(0, limit).map(({ m, cause }) => ({
        Vụ: m.code ?? m.caseId,
        'Chỉ tiêu': m.field,
        'Nguyên nhân': cause,
        V1: fmt(m.values.v1),
        v2: fmt(m.values.v2),
        'Sổ nợ': fmt(m.values.led),
      })),
    );
  }
}

async function main(): Promise<number> {
  const scriptEnv = resolveScriptEnv({ argv });
  if (!scriptEnv.explicit) {
    throw new Error(
      'Chỉ định file env tường minh: .env.<tenant>-<stage> | --env=<file> | --target=<tenant>-<stage>',
    );
  }
  console.log(`ENV : ${scriptEnv.envSource}`);
  console.log(
    `DB  : ${scriptEnv.dbLabel}${scriptEnv.isProduction ? ' [PRODUCTION]' : ''}`,
  );
  console.log('MODE: READ ONLY');

  // Nạp sau khi env đã được resolve, để DataSource đọc đúng DATABASE_URL.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  const from = argValue('from') ?? GARAGE_DEBT_BASELINE_DATE;
  const limit = Number(argValue('limit') ?? 50);
  const qr = ds.createQueryRunner();
  await qr.connect();
  try {
    await qr.query('BEGIN TRANSACTION READ ONLY');
    const [{ db }] = (await qr.query('SELECT current_database() AS db')) as {
      db: string;
    }[];
    console.log(`current_database() = ${db} | từ ${from}`);

    const recvRows = (await qr.query(RECEIVABLE_RECONCILE_SQL, [
      from,
    ])) as ReconcileRow[];
    const recv = reconcileRows(recvRows, ['bal']);
    const payRows = (await qr.query(PAYABLE_RECONCILE_SQL, [
      from,
    ])) as ReconcileRow[];
    const pay = reconcileRows(payRows, ['cost', 'paid', 'bal']);
    const ids = [...new Set(pay.mismatches.map((m) => m.caseId))];
    const sourceRows = (await qr.query(RECONCILE_CASE_SOURCES_SQL, [
      ids,
    ])) as (Parameters<typeof toReconcileCaseSource>[0] & {
      case_id: string;
    })[];
    printSection('PHẢI THU (bal = còn phải thu)', recv, limit);
    printSection(
      'PHẢI TRẢ (cost, paid = đã chi, bal = còn phải trả)',
      pay,
      limit,
    );

    const recvClass = classifyReceivableMismatches(
      recv.mismatches,
      new Map(recvRows.map((r) => [r.case_id, Number(r.hh ?? 0)])),
    );
    const payClass = classifyPayableMismatches(
      pay.mismatches,
      new Map(payRows.map((r) => [r.case_id, r])),
      new Map(sourceRows.map((r) => [r.case_id, toReconcileCaseSource(r)])),
    );
    console.log('\n=== PHÂN LOẠI ===');
    printClassification('Phải thu', recvClass, limit);
    printClassification('Phải trả', payClass, limit);

    const mismatch = recvClass.ledger.length + payClass.ledger.length;
    const unexplained = [...recvClass.v1, ...payClass.v1].filter(
      (x) => x.cause === 'UNEXPLAINED',
    ).length;
    console.log(`\nMISMATCH ${mismatch}`);
    console.log(`UNEXPLAINED ${unexplained}`);
    return mismatch + unexplained;
  } finally {
    await qr.query('ROLLBACK').catch(() => undefined);
    await qr.release();
    await ds.destroy();
  }
}

main()
  .then((n) => process.exit(n > 0 ? 1 : 0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  });
