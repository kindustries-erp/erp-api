/**
 * repair-statements-from-v1.ts (KINDU-5369)
 *
 * Sửa ngày giờ, mã phiếu sao kê V2 theo dữ liệu gốc V1 và rã mọi liên kết của sao kê V2 (cấn trừ, phiếu garage) để
 * đối soát rồi gắn lại. Quy tắc ở `statement-v1-repair.plan.ts`. V1 chỉ đọc. Một transaction, sai một điều kiện thì
 * ROLLBACK.
 *
 * Mặc định DRY-RUN (làm hết rồi ROLLBACK). Ghi cần `--apply --confirm=<tên DB>` ở MỌI DB; backup DB trước.
 * File khôi phục ghi vào `backups/statement-v2-repair/`; trả lại như cũ bằng `--revert=<file>` (cùng cờ ghi).
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/cashflow-vouchers-management/scripts/repair-statements-from-v1.ts --target=greenway-production
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

import type { DataSource, EntityManager } from 'typeorm';

import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import { resolvePgConnection } from '../../../../db/pg-connection.helper';
import { CashflowStatementGapService } from '../services/cashflow-statement-gap.service';
import {
  planRepair,
  type StatementChange,
  type StatementState,
  type V1StatementRow,
  type V2StatementRow,
} from './statement-v1-repair.plan';
import * as sql from './statement-v1-repair.sql';

const REASON = 'Rã liên kết sao kê V2 để đối soát lại (KINDU-5369)';
const argv = process.argv.slice(2);
const argValue = (name: string) =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

interface RevertFile {
  database: string;
  createdAt: string;
  statements: (StatementChange & { updatedAt: string })[];
  netoffs: { id: string; updatedAt: string }[];
  reversalIds: string[];
  vouchers: { id: string; managementId: string; updatedAt: string }[];
  batches: { id: string }[];
}

type Digests = Record<string, string | null>;
type AccountTotal = {
  sourceType: 'BANK' | 'CASH';
  accountId: string;
  rows: number;
  credit: string;
  debit: string;
};

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
function assertThat(ok: boolean, message: string): void {
  if (!ok) throw new Error(message);
}

async function select<T>(
  manager: EntityManager,
  query: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await manager.query(query, params)) as T[];
}

/** Số dòng bị ảnh hưởng của UPDATE/DELETE (TypeORM trả `[rows, count]`). */
async function write(
  manager: EntityManager,
  query: string,
  params: unknown[],
): Promise<number> {
  const [, count] = (await manager.query(query, params)) as [unknown, number];
  return count;
}

async function digests(
  manager: EntityManager,
  queries: Readonly<Record<string, string>>,
): Promise<Digests> {
  const out: Digests = {};
  for (const [name, query] of Object.entries(queries)) {
    out[name] = (await select<{ sum: string | null }>(manager, query))[0].sum;
  }
  return out;
}

function assertSame(before: Digests, after: Digests): void {
  const changed = Object.keys(before).filter((k) => before[k] !== after[k]);
  assertThat(
    !changed.length,
    `Dữ liệu ngoài phạm vi bị đổi: ${changed.join(', ')}`,
  );
}

/** Tổng và khoảng thiếu từng tài khoản, đọc trong chính transaction đang chạy. */
async function accountReport(manager: EntityManager) {
  const gaps = new CashflowStatementGapService({
    query: (q: string, p: unknown[]) => manager.query(q, p),
  } as unknown as DataSource);
  const out: (AccountTotal & { status: string; gaps: number })[] = [];
  for (const t of await select<AccountTotal>(manager, sql.ACCOUNT_TOTALS_SQL)) {
    const report = await gaps.find({
      sourceType: t.sourceType,
      id: t.accountId,
    });
    out.push({ ...t, status: report.status, gaps: report.gaps.length });
  }
  return out;
}

const hasBatches = async (manager: EntityManager) =>
  (
    await select<{ ok: boolean }>(
      manager,
      `SELECT to_regclass('finance_import_batches') IS NOT NULL AS ok`,
    )
  )[0].ok;

async function reconcile(manager: EntityManager): Promise<void> {
  const [result] = await select<
    Record<'onlyV1' | 'onlyV2' | 'different' | 'matched', number>
  >(manager, sql.RECONCILE_SQL);
  console.log(
    `[ĐỐI SOÁT V1] khớp ${result.matched} | chỉ ở V1 ${result.onlyV1} | chỉ ở V2 ${result.onlyV2} | lệch nội dung ${result.different}`,
  );
  assertThat(
    !result.onlyV1 && !result.different,
    'V1 và V2 chưa khớp, xử lý trước khi sửa',
  );
}

async function repair(
  manager: EntityManager,
  database: string,
): Promise<RevertFile> {
  await reconcile(manager);
  const [blockers] = await select<{ journals: number; links: number }>(
    manager,
    sql.BLOCKERS_SQL,
  );
  assertThat(
    !blockers.journals && !blockers.links,
    `Còn ${blockers.journals} bút toán và ${blockers.links} link hóa đơn của sao kê, xử lý trước khi sửa`,
  );

  const untouched = await digests(manager, sql.UNTOUCHED_SQL);
  const accounts = await accountReport(manager);
  const v2 = await select<V2StatementRow & { updatedAt: string }>(
    manager,
    sql.V2_ROWS_SQL,
  );
  const changes = planRepair(
    await select<V1StatementRow>(manager, sql.V1_ROWS_SQL),
    v2,
  );
  const updatedAt = new Map(v2.map((r) => [r.id, r.updatedAt]));
  const netoffs = await select<{ id: string; updatedAt: string }>(
    manager,
    sql.ACTIVE_NETOFFS_SQL,
  );
  const vouchers = await select<RevertFile['vouchers'][number]>(
    manager,
    sql.LINKED_VOUCHERS_SQL,
  );
  const withBatches = await hasBatches(manager);
  const batches = withBatches
    ? await select<{ id: string }>(manager, sql.BATCHES_SQL)
    : [];

  const marked = await write(manager, sql.MARK_REVERSED_SQL, [
    ids(netoffs),
    REASON,
  ]);
  const reversalIds = ids(
    await select<{ id: string }>(manager, sql.INSERT_REVERSALS_SQL, [
      ids(netoffs),
      REASON,
    ]),
  );
  const unlinked = await write(manager, sql.UNLINK_VOUCHERS_SQL, [
    ids(vouchers),
  ]);
  const updated = await write(manager, sql.UPDATE_STATEMENTS_SQL, [
    JSON.stringify(changes.map((c) => ({ id: c.id, ...c.after }))),
  ]);
  const moved = changes.filter((c) => c.before.transDate !== c.after.transDate);
  if (withBatches) await write(manager, sql.REFRESH_BATCHES_SQL, [ids(moved)]);

  assertThat(
    marked === netoffs.length &&
      reversalIds.length === netoffs.length &&
      unlinked === vouchers.length &&
      updated === changes.length,
    'Số dòng ghi không khớp kế hoạch',
  );
  assertSame(untouched, await digests(manager, sql.UNTOUCHED_SQL));
  assertThat(
    !(await select(manager, sql.ACTIVE_NETOFFS_SQL)).length &&
      !(await select(manager, sql.LINKED_VOUCHERS_SQL)).length,
    'Vẫn còn liên kết sao kê',
  );
  const [codes] = await select<Record<'wrongPrefix' | 'wrongDate', number>>(
    manager,
    sql.CODE_CHECK_SQL,
    [ids(changes)],
  );
  assertThat(
    !codes.wrongPrefix && !codes.wrongDate,
    `Mã phiếu sai ngày ${codes.wrongPrefix}, ngày khác thời điểm ${codes.wrongDate}`,
  );
  const after = await accountReport(manager);
  console.table(
    after.map((a, i) => ({
      'Tài khoản': `${a.sourceType} ${a.accountId.slice(0, 8)}`,
      Dòng: a.rows,
      Thu: a.credit,
      Chi: a.debit,
      'Sao kê trước': accounts[i].status,
      'Sao kê sau': a.status,
    })),
  );
  assertThat(
    after.every((a, i) => a.gaps <= accounts[i].gaps),
    'Sửa xong lại xuất hiện khoảng thiếu sao kê',
  );
  const clock = (c: StatementChange['clock']) =>
    changes.filter((x) => x.clock === c).length;
  console.log(
    `[KẾ HOẠCH] sửa ${changes.length} dòng (ngân hàng ${clock('VN')}, sổ quỹ ${clock('DATE_ONLY')}), đổi ngày ${moved.length}, ` +
      `đổi khóa trùng ${changes.filter((c) => c.before.dedupeKey !== c.after.dedupeKey).length} | đảo ${netoffs.length} cấn trừ | gỡ ${vouchers.length} phiếu garage`,
  );
  return {
    database,
    createdAt: new Date().toISOString(),
    statements: changes.map((c) => ({
      ...c,
      updatedAt: updatedAt.get(c.id) as string,
    })),
    netoffs,
    reversalIds,
    vouchers,
    batches,
  };
}

const stateKey = (s: StatementState) =>
  JSON.stringify([
    s.transactedAt,
    s.transDate,
    s.efdDate,
    s.voucherCode,
    s.dedupeKey,
  ]);

async function revert(manager: EntityManager, file: RevertFile): Promise<void> {
  const current = new Map(
    (await select<V2StatementRow>(manager, sql.V2_ROWS_SQL)).map((r) => [
      r.id,
      r,
    ]),
  );
  const edited = file.statements.filter((s) => {
    const row = current.get(s.id);
    return !row || stateKey(row) !== stateKey(s.after);
  });
  assertThat(
    !edited.length,
    `${edited.length} dòng sao kê đã đổi sau khi sửa, không hoàn tác tự động được`,
  );
  assertThat(
    !(await select(manager, sql.ACTIVE_NETOFFS_SQL)).length,
    'Đã có cấn trừ mới, không hoàn tác tự động được',
  );
  // Xóa dòng đảo trước: dòng gốc chỉ còn hiệu lực khi không còn dòng đảo trỏ tới.
  const counts = [
    await write(manager, sql.DELETE_REVERSALS_SQL, [file.reversalIds]),
    await write(manager, sql.REVERT_NETOFFS_SQL, [
      JSON.stringify(file.netoffs),
    ]),
    await write(manager, sql.REVERT_VOUCHERS_SQL, [
      JSON.stringify(file.vouchers),
    ]),
    await write(manager, sql.UPDATE_STATEMENTS_SQL, [
      JSON.stringify(
        file.statements.map((s) => ({
          id: s.id,
          ...s.before,
          updatedAt: s.updatedAt,
        })),
      ),
    ]),
  ];
  if (file.batches.length)
    await write(manager, sql.REVERT_BATCHES_SQL, [
      JSON.stringify(file.batches),
    ]);
  const expected = [
    file.netoffs.length,
    file.netoffs.length,
    file.vouchers.length,
    file.statements.length,
  ];
  assertThat(
    counts.every((c, i) => c === expected[i]),
    `Số dòng hoàn tác ${counts.join('/')} khác file ${expected.join('/')} (đã có phiếu gắn lại?)`,
  );
  console.log(
    `[HOÀN TÁC] ${counts[3]} dòng sao kê, ${counts[1]} cấn trừ, ${counts[2]} phiếu garage`,
  );
}

async function main(): Promise<void> {
  const env = resolveScriptEnv({ argv });
  if (!env.explicit) {
    throw new Error('Chỉ định file env tường minh: --env=<file> | --target=');
  }
  const guard = getWriteGuard(env, argv);
  const confirmed = guard.allowed && argValue('confirm') === env.dbName;
  console.log(describeScriptEnv(env));
  const revertPath = argValue('revert');
  const file = revertPath
    ? (JSON.parse(readFileSync(revertPath, 'utf8')) as RevertFile)
    : null;

  // Nạp sau khi env đã được resolve, để DataSource đọc đúng DATABASE_URL.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
  const ds: DataSource = require('../../../../db/data-source').default;
  // SSL theo `sslmode` trong URL, bỏ qua `DB_SSL`: env từng có cả `sslmode=require` và `DB_SSL=false`.
  ds.setOptions(
    resolvePgConnection(env.config.DATABASE_URL ?? env.databaseUrl),
  );
  await ds.initialize();
  const qr = ds.createQueryRunner();
  await qr.connect();
  await qr.startTransaction();
  try {
    const { manager } = qr;
    await manager.query(`SET LOCAL timezone = 'UTC'`);
    const [{ db }] = await select<{ db: string }>(
      manager,
      'SELECT current_database() AS db',
    );
    assertThat(db === env.dbName, `Đang nối ${db}, khác ${env.dbName}`);
    assertThat(!file || file.database === db, 'File khôi phục của DB khác');
    console.log(
      `[DB] ${db} | ${confirmed ? 'GHI (sẽ COMMIT)' : `CHẠY THỬ (ROLLBACK; ghi cần --apply --confirm=${db})`}`,
    );
    await manager.query(`SET LOCAL lock_timeout = '10s'`);
    await manager.query(
      `LOCK TABLE ${sql.V2_TABLES.join(', ')} IN SHARE ROW EXCLUSIVE MODE`,
    );
    console.log(
      '[TRƯỚC]',
      JSON.stringify(await digests(manager, sql.WRITTEN_SQL)),
    );
    const result = file ? null : await repair(manager, db);
    if (file) await revert(manager, file);
    console.log(
      '[SAU]',
      JSON.stringify(await digests(manager, sql.WRITTEN_SQL)),
    );

    if (!confirmed) {
      await qr.rollbackTransaction();
      console.log('[XONG] Đã ROLLBACK, DB không đổi.');
      return;
    }
    if (
      result &&
      result.statements.length + result.netoffs.length + result.vouchers.length
    ) {
      const dir = join(process.cwd(), 'backups', 'statement-v2-repair');
      mkdirSync(dir, { recursive: true });
      const path = join(
        dir,
        `revert-${db}-${result.createdAt.replace(/[:.]/g, '-')}.json`,
      );
      writeFileSync(path, JSON.stringify(result, null, 1), { mode: 0o600 });
      console.log(`[FILE KHÔI PHỤC] ${path}`);
    }
    await qr.commitTransaction();
    console.log('[XONG] Đã COMMIT.');
  } catch (err) {
    if (qr.isTransactionActive) await qr.rollbackTransaction();
    throw err;
  } finally {
    await qr.release();
    await ds.destroy();
  }
}

main().catch((err: unknown) => {
  console.error('[LỖI, KHÔNG GHI]', err instanceof Error ? err.message : err);
  process.exit(1);
});
