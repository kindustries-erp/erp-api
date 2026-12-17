/**
 * scripts/check-cases-garage-source.ts
 *
 * CHỈ ĐỌC DB. Hai phép đối chiếu của runbook backfill cases-garage (mục 4):
 *   1. cột ngoài dự kiến không đổi so mốc: chụp mốc bằng `--save-baseline=<file>` TRƯỚC khi ghi,
 *      so bằng `--baseline=<file>` sau bước `cases`. Cột backfill được ghi và `source_snapshot` bị bỏ qua;
 *   2. field báo giá (đầu phiếu, dòng) và ngày khớp dữ liệu gốc KGara. Đọc nguồn độc lập với mapper;
 *      ô đã sửa đè ở V2 và dòng đã xóa ở V2 được bỏ qua.
 * In `BASELINE <n>` (khi có --baseline) và `SOURCE <m>`; exit 1 khi khác 0, exit 2 khi lỗi chạy.
 *
 * Env: BẮT BUỘC chỉ định tường minh: <.env.xxx> | --env=<file> | --target=<tenant>-<stage> | ENV_FILE
 * Ví dụ: TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *   scripts/check-cases-garage-source.ts .env.greenway-staging --save-baseline=backups/baseline.json
 */
import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import {
  resolveScriptEnv,
  ScriptEnvError,
} from '../src/common/scripts/load-script-env';
import {
  CASE_QUOTE_COLUMNS,
  LINE_QUOTE_COLUMNS,
} from '../src/v2/modules/cases-garage/helpers/case-quote-backfill.plan';
import { isLineDeleted } from '../src/v2/modules/cases-garage/helpers/case-override.helper';
import {
  CASE_SOURCE_FIELDS,
  countBaselineDiff,
  diffBaseline,
  LINE_SOURCE_FIELDS,
  sourceDifferences,
  type BaselineRow,
} from '../src/v2/modules/cases-garage/helpers/case-source-compare.helper';
import {
  buildBaselineSql,
  buildSourceDateSql,
  SOURCE_CASES_SQL,
  SOURCE_DATE_CHECKS,
  SOURCE_LINES_SQL,
} from '../src/v2/modules/cases-garage/legacy-source/legacy-case-source-check.sql';

const SAMPLE_SIZE = 5;
const BASELINE_TABLES = [
  ['cases_garage', CASE_QUOTE_COLUMNS],
  ['case_lines_garage', LINE_QUOTE_COLUMNS],
] as const;
type Table = (typeof BASELINE_TABLES)[number][0];

interface BaselineFile {
  database: string;
  createdAt: string;
  tables: Record<Table, BaselineRow[]>;
}

const flag = (argv: string[], name: string): string | null =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) || null;

async function readTables(client: Client): Promise<BaselineFile['tables']> {
  const tables = {} as BaselineFile['tables'];
  for (const [table, columns] of BASELINE_TABLES) {
    const ignored = [...Object.values(columns), 'source_snapshot'];
    tables[table] = (
      await client.query(buildBaselineSql(table), [ignored])
    ).rows;
  }
  return tables;
}

async function checkBaseline(
  client: Client,
  baseline: BaselineFile,
): Promise<number> {
  console.log(`\n=== Cột ngoài dự kiến so mốc ${baseline.createdAt}`);
  const current = await readTables(client);
  let total = 0;
  for (const [table] of BASELINE_TABLES) {
    const diff = diffBaseline(baseline.tables[table], current[table]);
    total += countBaselineDiff(diff);
    console.log(
      `  ${table}: ${baseline.tables[table].length} → ${current[table].length} dòng; ` +
        `thêm ${diff.added.length}, mất ${diff.removed.length}` +
        (diff.newColumns.length
          ? `; cột mới (không so): ${diff.newColumns.join(', ')}`
          : ''),
    );
    for (const column of diff.missingColumns) {
      console.log(`  ✗ mất cột ${column}`);
    }
    for (const [column, ids] of Object.entries(diff.changed)) {
      console.log(
        `  ✗ ${column}: ${ids.length} dòng (vd. ${ids.slice(0, SAMPLE_SIZE).join(', ')})`,
      );
    }
    for (const [name, ids] of [
      ['thêm', diff.added],
      ['mất', diff.removed],
    ] as const) {
      if (ids.length) {
        console.log(
          `  ✗ dòng ${name}: ${ids.slice(0, SAMPLE_SIZE).join(', ')}`,
        );
      }
    }
  }
  return total;
}

async function checkSource(client: Client): Promise<number> {
  console.log('\n=== Field báo giá và ngày so dữ liệu gốc KGara');
  const found = new Map<string, string[]>();
  const add = (kind: string, sample: string) => {
    found.set(kind, [...(found.get(kind) ?? []), sample]);
  };

  const cases = (await client.query(SOURCE_CASES_SQL)).rows;
  for (const row of cases) {
    if (row.overrides?.quoteDetail) continue;
    const hasRaw = row.raw_data && Object.keys(row.raw_data).length > 0;
    if (!hasRaw) {
      if (row.quote_detail)
        add('phiếu.quoteDetail không có nguồn', row.case_code);
      continue;
    }
    for (const field of sourceDifferences(
      CASE_SOURCE_FIELDS,
      row.quote_detail,
      row.raw_data,
    )) {
      add(`phiếu.${field}`, row.case_code);
    }
  }

  const lines = (await client.query(SOURCE_LINES_SQL)).rows;
  for (const row of lines) {
    const overrides = row.overrides ?? {};
    if (isLineDeleted(overrides)) continue;
    const fields = LINE_SOURCE_FIELDS.filter(
      ([column]) =>
        !Object.entries(LINE_QUOTE_COLUMNS).some(
          ([prop, c]) => c === column && prop in overrides,
        ),
    );
    for (const column of sourceDifferences(
      fields,
      row,
      row.raw_line ?? undefined,
    )) {
      add(`dòng.${column}`, `${row.case_code} ${row.id}`);
    }
  }

  for (const check of SOURCE_DATE_CHECKS) {
    const rows = (await client.query(buildSourceDateSql(check))).rows;
    for (const r of rows) {
      add(`ngày.${check[1]}`, `${r.case_code}: ${r.stored} ≠ ${r.expected}`);
    }
  }

  console.log(`  ${cases.length} phiếu đồng bộ, ${lines.length} dòng.`);
  let total = 0;
  for (const [kind, samples] of found) {
    total += samples.length;
    console.log(`  ✗ ${kind}: ${samples.length}`);
    for (const s of samples.slice(0, SAMPLE_SIZE)) console.log(`      ${s}`);
  }
  if (!total) console.log('  ✓ không có chỗ lệch');
  return total;
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const env = resolveScriptEnv({ argv });
  if (!env.explicit) {
    throw new ScriptEnvError('Phải chỉ định file env tường minh.');
  }
  if (argv.includes('--apply')) {
    throw new ScriptEnvError('Script chỉ đọc, không nhận --apply.');
  }
  const savePath = flag(argv, 'save-baseline');
  const baselinePath = flag(argv, 'baseline');
  console.log(`ENV : ${env.envSource}\nDB  : ${env.dbLabel}\nMODE: READ ONLY`);

  const client = new Client({
    connectionString: env.databaseUrl,
    ssl: env.ssl,
    options: '-c default_transaction_read_only=on -c TimeZone=UTC',
  });
  await client.connect();
  try {
    // Một ảnh dữ liệu cho mọi câu đọc.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { db } = (await client.query('SELECT current_database() AS db'))
      .rows[0];
    console.log(`current_database() = ${db}`);

    if (savePath) {
      const file = path.resolve(process.cwd(), savePath);
      if (fs.existsSync(file)) {
        throw new ScriptEnvError(`File mốc đã tồn tại, không ghi đè: ${file}`);
      }
      const record: BaselineFile = {
        database: db,
        createdAt: new Date().toISOString(),
        tables: await readTables(client),
      };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(record));
      console.log(
        `Đã lưu mốc: ${record.tables.cases_garage.length} phiếu, ${record.tables.case_lines_garage.length} dòng → ${file}`,
      );
      return 0;
    }

    let baselineDiffs = 0;
    if (baselinePath) {
      const baseline = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), baselinePath), 'utf8'),
      ) as BaselineFile;
      if (baseline.database !== db) {
        throw new ScriptEnvError(
          `File mốc của DB ${baseline.database}, đang đọc ${db}.`,
        );
      }
      baselineDiffs = await checkBaseline(client, baseline);
    }
    const sourceDiffs = await checkSource(client);
    console.log(
      (baselinePath ? `\nBASELINE ${baselineDiffs}` : '') +
        `\nSOURCE ${sourceDiffs}`,
    );
    return baselineDiffs + sourceDiffs;
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    await client.end();
  }
}

main()
  .then((n) => process.exit(n > 0 ? 1 : 0))
  .catch((err) => {
    console.error(
      err instanceof ScriptEnvError
        ? `❌ ${err.message}`
        : (err as Error).stack,
    );
    process.exit(2);
  });
