/**
 * scripts/backfill-operating-expenses-garage.ts
 *
 * Chiếu toàn bộ (hoặc một khoảng kỳ) `kgara_operating_expenses` (V1) sang `operating_expenses_garage` (V2)
 * bằng CHÍNH `OperatingExpenseGarageProjectorService.syncAll` (một mapper duy nhất, cùng UUID, source=KGARA_V1,
 * idempotent). Dòng V2 nguồn KGARA_V1 mà V1 không còn thì xóa mềm. Không đụng dòng NATIVE.
 *
 * Env: BẮT BUỘC theo quy ước loader (src/common/scripts/load-script-env.ts), không có file mặc định:
 *   <.env.xxx> (tham số vị trí) | --env=<file> | --target=<tenant>-<stage> | ENV_FILE | .env
 *
 * Ví dụ (chạy trong thư mục erp-api, TS_NODE_TRANSPILE_ONLY=1):
 *   node -r ts-node/register -r tsconfig-paths/register scripts/backfill-operating-expenses-garage.ts .env.greenway-staging            # dry-run + đối soát
 *   node -r ts-node/register -r tsconfig-paths/register scripts/backfill-operating-expenses-garage.ts .env.greenway-staging --apply
 *   node -r ts-node/register -r tsconfig-paths/register scripts/backfill-operating-expenses-garage.ts .env.greenway-production --apply --confirm=erp_greenway_production
 *
 * Tham số khác: --from=YYYY-MM  --to=YYYY-MM (khoảng kỳ, gồm hai đầu)  --apply  --confirm=<tên DB>
 * Mặc định là dry-run: chỉ đếm và đối soát, KHÔNG ghi DB.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
  ScriptEnvError,
} from '../src/common/scripts/load-script-env';
import type { OpexPeriodRange } from '../src/v2/modules/operating-expenses-garage/legacy-source/legacy-opex.reader';
import { OperatingExpenseGarageProjectorService } from '../src/v2/modules/operating-expenses-garage/services/operating-expense-garage-projector.service';

const argValue = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];

function parsePeriod(raw: string | undefined, name: string) {
  if (!raw) return undefined;
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(raw);
  if (!m) throw new ScriptEnvError(`--${name} phải dạng YYYY-MM`);
  return { year: Number(m[1]), month: Number(m[2]) };
}

/** Điều kiện khoảng kỳ cho SQL thô (tham số $1, $2 là chỉ số tháng). */
function rangeSql(range: OpexPeriodRange): { where: string; params: number[] } {
  const parts: string[] = [];
  const params: number[] = [];
  const idx = '(period_year * 12 + period_month - 1)';
  if (range.from) {
    params.push(range.from.year * 12 + range.from.month - 1);
    parts.push(`${idx} >= $${params.length}`);
  }
  if (range.to) {
    params.push(range.to.year * 12 + range.to.month - 1);
    parts.push(`${idx} <= $${params.length}`);
  }
  return { where: parts.length ? `AND ${parts.join(' AND ')}` : '', params };
}

interface MonthRow {
  y: number;
  m: number;
  n: string;
  amount: string;
  oj: string;
}

/** Số dòng và tổng tiền theo tháng của V1 và V2 (KGARA_V1, chưa xóa); trả các tháng lệch. */
async function reconcile(ds: DataSource, range: OpexPeriodRange) {
  const { where, params } = rangeSql(range);
  const byMonth = async (sql: string) =>
    new Map(
      ((await ds.query(sql, params)) as MonthRow[]).map((r) => [
        `${r.y}-${String(r.m).padStart(2, '0')}`,
        `${r.n}|${r.amount}|${r.oj}`,
      ]),
    );
  const v1 = await byMonth(
    `SELECT period_year y, period_month m, COUNT(*) n, SUM(amount)::numeric(20,2)::text amount, SUM(oj_amount)::numeric(20,2)::text oj
       FROM kgara_operating_expenses WHERE true ${where} GROUP BY 1, 2`,
  );
  const v2 = await byMonth(
    `SELECT period_year y, period_month m, COUNT(*) n, SUM(amount)::numeric(20,2)::text amount, SUM(oj_amount)::numeric(20,2)::text oj
       FROM operating_expenses_garage WHERE source = 'KGARA_V1' AND is_deleted = false ${where} GROUP BY 1, 2`,
  );
  const months = [...new Set([...v1.keys(), ...v2.keys()])].sort();
  const drift = months
    .filter((k) => v1.get(k) !== v2.get(k))
    .map((k) => ({ month: k, v1: v1.get(k) ?? '-', v2: v2.get(k) ?? '-' }));
  const total = (m: Map<string, string>) =>
    [...m.values()].reduce((s, v) => s + Number(v.split('|')[0]), 0);
  return { months: months.length, v1Rows: total(v1), v2Rows: total(v2), drift };
}

async function main() {
  const argv = process.argv.slice(2);
  const scriptEnv = resolveScriptEnv({ argv });
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));
  if (guard.apply && !guard.allowed) throw new ScriptEnvError(guard.message);

  const range: OpexPeriodRange = {
    from: parsePeriod(argValue('from'), 'from'),
    to: parsePeriod(argValue('to'), 'to'),
  };

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const baseDs: DataSource = require('../src/db/data-source').default;
  const ds = new DataSource({
    ...(baseDs.options as any),
    url: scriptEnv.databaseUrl,
    ssl: scriptEnv.ssl,
    extra: scriptEnv.ssl ? { ssl: scriptEnv.ssl } : {},
  });
  await ds.initialize();
  try {
    const db = (await ds.query('SELECT current_database() AS db'))[0].db;
    console.log(`📌 current_database() = ${db}`);
    console.log('Khoảng kỳ:', range.from || range.to ? range : 'toàn bộ');

    const before = await reconcile(ds, range);
    console.log(
      `Trước: V1 ${before.v1Rows} dòng, V2 (KGARA_V1) ${before.v2Rows} dòng, ${before.drift.length}/${before.months} tháng lệch.`,
    );
    if (!guard.allowed) {
      console.log('\nDRY-RUN: không ghi DB. Thêm --apply để chiếu.');
      return;
    }

    const result = await new OperatingExpenseGarageProjectorService(ds).syncAll(
      range,
    );
    console.log('\nKết quả:', result);

    const after = await reconcile(ds, range);
    console.log(
      `Sau: V1 ${after.v1Rows} dòng, V2 (KGARA_V1) ${after.v2Rows} dòng, ${after.drift.length}/${after.months} tháng lệch.`,
    );
    after.drift
      .slice(0, 20)
      .forEach((d) => console.log(`  ✗ ${d.month}: V1 ${d.v1} | V2 ${d.v2}`));
    if (after.drift.length) process.exitCode = 1;
  } finally {
    await ds.destroy();
  }
}

main().catch((err) => {
  if (err instanceof ScriptEnvError) {
    console.error(`❌ ${err.message}`);
    process.exit(2);
  }
  console.error(err);
  process.exit(1);
});
