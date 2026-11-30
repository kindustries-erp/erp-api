/**
 * scripts/restore-cases-garage-backfill.ts
 *
 * Khôi phục `cases_garage` và `case_lines_garage` từ file
 * `backups/cases-garage-backfill-old-values-*.json` của `backfill-cases-garage-quote-fields.ts`.
 * Chỉ ghi các cột backfill đã ghi và `source_snapshot`; không đổi `updated_at`.
 *
 * Mặc định DRY-RUN trong phiên chỉ đọc: phân loại từng dòng
 *   SAFE        còn đúng giá trị backfill đã ghi → khôi phục được
 *   RESTORED    đã bằng giá trị cũ → bỏ qua
 *   CONFLICT    đã bị sửa sau backfill (đồng bộ, người dùng) → không ghi
 *   MISSING     dòng không còn
 *   UNVERIFIED  file bản cũ, không có giá trị sau backfill để so
 *
 * Ghi: `--apply --expect-cases=<n> --expect-lines=<m>` (số dòng sẽ ghi do dry-run in ra);
 * DB production thêm `--confirm=<tên DB>`. Một transaction `SERIALIZABLE`; lỗi thì rollback.
 * Tùy chọn: `--skip-conflicts`, `--allow-unverified` (chỉ cho file bản cũ).
 *
 * Env: BẮT BUỘC chỉ định tường minh: <.env.xxx> | --env=<file> | --target=<tenant>-<stage> | ENV_FILE
 *
 * Ví dụ (chạy trong thư mục erp-api, đặt TS_NODE_TRANSPILE_ONLY=1):
 *   node -r ts-node/register -r tsconfig-paths/register scripts/restore-cases-garage-backfill.ts .env.greenway-staging --file=backups/<tên file>.json
 */
import 'reflect-metadata';
import * as fs from 'fs';
import { Client } from 'pg';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
  ScriptEnvError,
} from '../src/common/scripts/load-script-env';
import {
  buildRestoreSql,
  buildUnchangedColumnsSql,
  classifyRestoreRow,
  parseBackfillRecord,
  planRestoreGate,
  type RestoreRow,
  type RestoreState,
} from '../src/v2/modules/cases-garage/helpers/case-backfill-restore.plan';
import {
  CASE_QUOTE_COLUMNS,
  LINE_QUOTE_COLUMNS,
} from '../src/v2/modules/cases-garage/helpers/case-quote-backfill.plan';

const TABLES = [
  { key: 'cases', table: 'cases_garage', columns: CASE_QUOTE_COLUMNS },
  { key: 'lines', table: 'case_lines_garage', columns: LINE_QUOTE_COLUMNS },
] as const;

type TableKey = (typeof TABLES)[number]['key'];

interface Checked {
  row: RestoreRow;
  state: RestoreState;
}

const argValue = (argv: string[], name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** `null` = dòng không còn. */
async function matches(
  client: Client,
  sql: string,
  id: string,
  values: Record<string, unknown>,
): Promise<boolean | null> {
  const result = await client.query(sql, [id, JSON.stringify(values)]);
  return result.rows.length ? result.rows[0].same === true : null;
}

async function check(
  client: Client,
  table: (typeof TABLES)[number]['table'],
  sql: string,
  row: RestoreRow,
): Promise<Checked> {
  const old = await matches(client, sql, row.id, row.old);
  const after =
    row.after && old !== null
      ? await matches(client, sql, row.id, row.after)
      : null;
  const changedLater =
    row.defaulted.length > 0 && old === false
      ? (await matches(
          client,
          buildUnchangedColumnsSql(table, row.defaulted),
          row.id,
          row.old,
        )) === false
      : false;
  return {
    row,
    state: classifyRestoreRow({
      exists: old !== null,
      matchesOld: old === true,
      matchesAfter: row.after ? after === true : null,
      changedLater,
    }),
  };
}

const emptyCounts = (): Record<RestoreState, number> => ({
  SAFE: 0,
  RESTORED: 0,
  CONFLICT: 0,
  MISSING: 0,
  UNVERIFIED: 0,
});

async function main() {
  const argv = process.argv.slice(2);
  const scriptEnv = resolveScriptEnv({ argv });
  if (!scriptEnv.explicit) {
    throw new ScriptEnvError('Phải chỉ định file env tường minh.');
  }
  const file = argValue(argv, 'file');
  if (!file) throw new ScriptEnvError('Thiếu --file=<file giá trị cũ>.');
  const record = parseBackfillRecord(JSON.parse(fs.readFileSync(file, 'utf8')));
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));
  if (guard.apply && !guard.allowed) throw new ScriptEnvError(guard.message);

  const client = new Client({
    connectionString: scriptEnv.databaseUrl,
    ssl: scriptEnv.ssl,
    options: guard.allowed ? undefined : '-c default_transaction_read_only=on',
  });
  await client.connect();
  try {
    const db = (await client.query('SELECT current_database() AS db')).rows[0]
      .db as string;
    console.log(`📌 current_database() = ${db}`);
    await client.query(
      guard.allowed
        ? 'BEGIN ISOLATION LEVEL SERIALIZABLE'
        : 'BEGIN TRANSACTION READ ONLY',
    );
    await run(client, argv, record, db, guard.allowed);
    await client.query(guard.allowed ? 'COMMIT' : 'ROLLBACK');
    console.log(
      guard.allowed
        ? '\nĐã khôi phục (một transaction).'
        : '\nDRY-RUN: không ghi DB.',
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

async function run(
  client: Client,
  argv: string[],
  record: ReturnType<typeof parseBackfillRecord>,
  db: string,
  write: boolean,
): Promise<void> {
  const total = emptyCounts();
  const targets = {} as Record<TableKey, RestoreRow[]>;
  const allowUnverified = argv.includes('--allow-unverified');

  for (const { key, table, columns } of TABLES) {
    const sql = buildRestoreSql(table, columns);
    const counts = emptyCounts();
    targets[key] = [];
    for (const row of record[key]) {
      const { state } = await check(client, table, sql.matches, row);
      counts[state] += 1;
      total[state] += 1;
      if (state === 'SAFE' || (state === 'UNVERIFIED' && allowUnverified)) {
        targets[key].push(row);
      }
      if (state === 'CONFLICT' || state === 'MISSING') {
        console.log(`  ${state} ${table} ${row.id}`);
      }
    }
    console.log(
      `${table}: ${record[key].length} dòng trong file →`,
      counts,
      `sẽ ghi ${targets[key].length}.`,
    );
  }

  const errors = planRestoreGate({
    recordDatabase: record.database,
    currentDatabase: db,
    counts: total,
    skipConflicts: argv.includes('--skip-conflicts'),
    allowUnverified,
  });
  for (const message of errors) console.log(`⛔ ${message}`);
  if (!write) return;
  if (errors.length) throw new ScriptEnvError('Chưa đủ điều kiện để ghi.');
  for (const { key } of TABLES) {
    const expected = argValue(argv, `expect-${key}`);
    if (expected !== String(targets[key].length)) {
      throw new ScriptEnvError(
        `Cần --expect-${key}=${targets[key].length} (đang là ${expected ?? 'trống'}).`,
      );
    }
  }

  for (const { key, table, columns } of TABLES) {
    const sql = buildRestoreSql(table, columns);
    for (const row of targets[key]) {
      const result = await client.query(sql.update, [
        row.id,
        JSON.stringify(row.old),
      ]);
      const same = await matches(client, sql.matches, row.id, row.old);
      if (result.rowCount !== 1 || same !== true) {
        throw new Error(`Khôi phục không đúng ở ${table} ${row.id}.`);
      }
    }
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
