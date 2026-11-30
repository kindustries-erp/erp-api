/**
 * scripts/backfill-cases-garage-quote-fields.ts
 *
 * Tính lại cho xe KGARA_SYNC theo quy tắc v2 (`rules/`): field báo giá, bộ số tiền, `data_warnings`
 * của `cases_garage` và field báo giá của `case_lines_garage`; gộp khóa tương ứng vào `source_snapshot`.
 * Giữ override; không đổi `updated_at`. Idempotent. Mặc định DRY-RUN trong phiên chỉ đọc.
 * Khi `--apply`, giá trị cũ được ghi ra `backups/` trước khi COMMIT.
 *
 * Env: BẮT BUỘC chỉ định tường minh: <.env.xxx> | --env=<file> | --target=<tenant>-<stage> | ENV_FILE
 *
 * Ví dụ (chạy trong thư mục erp-api, đặt TS_NODE_TRANSPILE_ONLY=1):
 *   node -r ts-node/register -r tsconfig-paths/register scripts/backfill-cases-garage-quote-fields.ts .env.greenway-staging
 *   node -r ts-node/register -r tsconfig-paths/register scripts/backfill-cases-garage-quote-fields.ts .env.greenway-staging --apply
 * DB production cần thêm --confirm=<tên DB>.
 */
import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
  ScriptEnvError,
} from '../src/common/scripts/load-script-env';
import {
  buildQuoteBackfillUpdate,
  changedProps,
  CASE_QUOTE_COLUMNS,
  LINE_QUOTE_COLUMNS,
  planLineQuoteBackfill,
  type QuoteBackfillPlan,
} from '../src/v2/modules/cases-garage/helpers/case-quote-backfill.plan';
import {
  BACKFILL_CASES_SQL,
  BACKFILL_LINES_SQL,
  planStoredCase,
} from '../src/v2/modules/cases-garage/legacy-source/legacy-case-backfill.source';
import { indexKgaraRawLines } from '../src/v2/modules/cases-garage/helpers/kgara-case-line-quote.mapper';

type Row = Record<string, any>;

const MONEY_PROPS = [
  'vatAmount',
  'customerReceivableAmount',
  'insurerReceivableAmount',
  'totalAmountWithTax',
  'paidAmount',
  'outstandingAmount',
  'revenue',
  'cost',
  'profit',
];

const fmt = (n: number) => Math.round(n).toLocaleString('vi-VN');

interface ColumnStat {
  changed: number;
  before: number;
  after: number;
}

function report(
  stats: Map<string, ColumnStat>,
  warnings: Map<string, number>,
  changedCases: number,
  total: number,
): void {
  console.log(
    `\nPhiếu KGARA_SYNC: ${total}. Phiếu có ít nhất một cột đổi: ${changedCases}.`,
  );
  console.log(
    'Cột đổi (số phiếu; tổng trước → sau, chỉ phiếu còn hiệu lực trong ERP):',
  );
  for (const [prop, s] of stats) {
    const sums = MONEY_PROPS.includes(prop)
      ? `; ${fmt(s.before)} → ${fmt(s.after)}`
      : '';
    console.log(`  ${prop}: ${s.changed}${sums}`);
  }
  console.log('Cảnh báo sẽ lưu:', Object.fromEntries(warnings));
}

async function main() {
  const argv = process.argv.slice(2);
  const scriptEnv = resolveScriptEnv({ argv });
  if (!scriptEnv.explicit) {
    throw new ScriptEnvError('Phải chỉ định file env tường minh.');
  }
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
      .db;
    console.log(`📌 current_database() = ${db}`);
    await client.query(
      guard.allowed
        ? 'BEGIN ISOLATION LEVEL SERIALIZABLE'
        : 'BEGIN TRANSACTION READ ONLY',
    );
    await run(client, guard.allowed);
    await client.query(guard.allowed ? 'COMMIT' : 'ROLLBACK');
    console.log(
      guard.allowed
        ? '\nĐã ghi (một transaction).'
        : '\nDRY-RUN: không ghi DB. Thêm --apply để ghi.',
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

async function run(client: Client, write: boolean): Promise<void> {
  const cases: Row[] = (await client.query(BACKFILL_CASES_SQL)).rows;
  const lines: Row[] = (await client.query(BACKFILL_LINES_SQL)).rows;
  const linesByCase = new Map<string, Row[]>();
  for (const line of lines) {
    const list = linesByCase.get(line.case_id) ?? [];
    list.push(line);
    linesByCase.set(line.case_id, list);
  }

  const stats = new Map<string, ColumnStat>();
  const warnings = new Map<string, number>();
  const rawLinesByCase = new Map<
    string,
    ReturnType<typeof indexKgaraRawLines>
  >();
  const updates: { sql: string; params: unknown[] }[] = [];
  const oldCases: Row[] = [];
  const oldLines: Row[] = [];

  for (const row of cases) {
    rawLinesByCase.set(row.id, indexKgaraRawLines(row.v1_raw));
    const plan = planStoredCase(row, linesByCase.get(row.id) ?? []);
    const changed = changedProps(CASE_QUOTE_COLUMNS, row, plan);
    for (const prop of changed) {
      const s = stats.get(prop) ?? { changed: 0, before: 0, after: 0 };
      s.changed += 1;
      stats.set(prop, s);
    }
    if (!row.is_deleted) {
      for (const prop of MONEY_PROPS) {
        const s = stats.get(prop) ?? { changed: 0, before: 0, after: 0 };
        const column = CASE_QUOTE_COLUMNS[prop];
        s.before += Number(row[column] ?? 0);
        s.after += Number(
          (prop in plan.patch ? plan.patch[prop] : row[column]) ?? 0,
        );
        stats.set(prop, s);
      }
      for (const code of plan.patch.dataWarnings as string[]) {
        warnings.set(code, (warnings.get(code) ?? 0) + 1);
      }
    }
    if (changed.length) {
      oldCases.push({
        id: row.id,
        case_code: row.case_code,
        source_snapshot: row.source_snapshot,
        ...Object.fromEntries(
          Object.values(CASE_QUOTE_COLUMNS).map((c) => [c, row[c]]),
        ),
      });
    }
    updates.push(
      buildQuoteBackfillUpdate(
        'cases_garage',
        CASE_QUOTE_COLUMNS,
        row.id,
        plan,
      ),
    );
  }

  for (const row of lines.filter((l) => l.external_id)) {
    const plan = planLineQuoteBackfill(
      rawLinesByCase.get(row.case_id) ?? indexKgaraRawLines(null),
      row.external_id,
      row.overrides ?? {},
    );
    if (changedProps(LINE_QUOTE_COLUMNS, row, plan).length) {
      oldLines.push({
        id: row.id,
        source_snapshot: row.source_snapshot,
        ...Object.fromEntries(
          Object.values(LINE_QUOTE_COLUMNS).map((c) => [c, row[c]]),
        ),
      });
    }
    updates.push(
      buildQuoteBackfillUpdate(
        'case_lines_garage',
        LINE_QUOTE_COLUMNS,
        row.id,
        plan,
      ),
    );
  }

  report(
    new Map([...stats].filter(([, s]) => s.changed > 0)),
    warnings,
    oldCases.length,
    cases.length,
  );
  console.log(`Dòng hạng mục có cột đổi: ${oldLines.length}.`);

  if (!write) return;
  for (const q of updates) await client.query(q.sql, q.params);
  const dir = path.resolve(process.cwd(), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const record = path.join(
    dir,
    `cases-garage-backfill-old-values-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  );
  fs.writeFileSync(
    record,
    JSON.stringify({ cases: oldCases, lines: oldLines }, null, 2),
  );
  console.log(`Giá trị cũ: ${record}`);
}

main().catch((err) => {
  if (err instanceof ScriptEnvError) {
    console.error(`❌ ${err.message}`);
    process.exit(2);
  }
  console.error(err);
  process.exit(1);
});
