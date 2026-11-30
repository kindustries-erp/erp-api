/**
 * fix-garage-commission-backup.ts — bước `backup`: `pg_dump -Fc` toàn bộ DB của file env vào
 * `backups/garage-commission/<db>-<thời điểm>/<db>.dump`, rồi kiểm bằng `pg_restore -l` (đủ dữ liệu các bảng
 * mà chuỗi script đụng tới). Không ghi DB. Mật khẩu chỉ đi qua biến môi trường của tiến trình con.
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-commission-backup.ts .env.greenway-staging
 */
import { spawnSync } from 'child_process';
import { mkdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { resolveScriptEnv } from '../../../../common/scripts/load-script-env';
import { argValue } from '../helpers/fix-garage-commission.guard';
import { runCommissionFixStep } from './fix-garage-commission.session';

const REQUIRED_TABLES = [
  'cases_garage',
  'case_lines_garage',
  'kgara_cases',
  'kgara_case_settlements',
  'kgara_cashflow_vouchers',
  'kgara_operating_expenses',
  'cashflow_vouchers_garage',
  'debts_garage',
  'debt_allocations_garage',
];

function pgEnv(databaseUrl: string): NodeJS.ProcessEnv {
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get('sslmode');
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    ...(sslmode ? { PGSSLMODE: sslmode } : {}),
  };
}

let failed = false;

void runCommissionFixStep(
  'backup',
  async (ctx) => {
    const { databaseUrl } = resolveScriptEnv({
      argv: ctx.argv,
      applyToEnv: false,
    });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = resolve(
      argValue(ctx.argv, 'out-dir') ??
        join('backups', 'garage-commission', `${ctx.db}-${stamp}`),
    );
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${ctx.db}.dump`);
    const env = pgEnv(databaseUrl);
    if (env.PGDATABASE !== ctx.db) {
      throw new Error(
        `URL trỏ ${env.PGDATABASE}, current_database() là ${ctx.db}.`,
      );
    }
    console.log(`pg_dump → ${file}`);
    const dump = spawnSync('pg_dump', ['-Fc', '-f', file], {
      env,
      stdio: 'inherit',
    });
    if (dump.status !== 0) throw new Error(`pg_dump thoát ${dump.status}.`);
    const list = spawnSync('pg_restore', ['-l', file], { encoding: 'utf8' });
    if (list.status !== 0) {
      throw new Error(`pg_restore -l thoát ${list.status}.`);
    }
    const data = list.stdout.split('\n').filter((l) => / TABLE DATA /.test(l));
    const missing = REQUIRED_TABLES.filter(
      (t) => !data.some((l) => l.includes(` ${t} `)),
    );
    console.log(
      `Kích thước: ${statSync(file).size} byte. Bảng có dữ liệu: ${data.length}. Thiếu: ${missing.join(', ') || 'không'}.`,
    );
    failed = missing.length > 0;
  },
  { readOnly: true },
).then(() => {
  if (failed) process.exit(1);
});
