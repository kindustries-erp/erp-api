/**
 * Đổi dòng ghi chú "[PB-*]" / "Plan B 10/12/2026:" thành "Cấn trừ đợt 2" trên
 * `erp_invoices.notes`, `erp_bank_transactions.note`, `kgara_case_linked_invoice.note`.
 * Chỉ sửa chữ trong ghi chú, không đụng cấn trừ hay số tiền.
 *
 * Dry-run (mặc định) chạy trong transaction rồi ROLLBACK. Ghi thật: `--apply --confirm=<tên DB>`.
 * Giá trị cũ ghi ở `backups/garage-debts-cleanup/revert-rename-markers-<giờ>.json`.
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/rename-garage-netoff-markers.ts .env.greenway-production
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import {
  NETOFF_MARKER_RENAMES,
  renameNetoffMarkers,
} from '../helpers/garage-netoff-marker-rename';

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) throw new Error('Chỉ định file env tường minh');

const TABLES = [
  { table: 'erp_invoices', column: 'notes' },
  { table: 'erp_bank_transactions', column: 'note' },
  { table: 'kgara_case_linked_invoice', column: 'note' },
] as const;

async function main(): Promise<void> {
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));
  const ds = new DataSource({
    type: 'postgres',
    url: scriptEnv.config.DATABASE_URL,
    ssl: scriptEnv.ssl,
  });
  await ds.initialize();
  const qr = ds.createQueryRunner();
  try {
    const [{ current_database: db }] = await ds.query(
      'SELECT current_database()',
    );
    console.log(`[DB] current_database() = ${db}`);
    await qr.connect();
    await qr.startTransaction();
    const revert: Record<string, unknown>[] = [];
    const patterns = NETOFF_MARKER_RENAMES.map(([from]) => `%${from}%`);
    for (const { table, column } of TABLES) {
      const rows: { id: string; v: string }[] = await qr.manager.query(
        `SELECT id::text AS id, ${column} AS v FROM ${table} WHERE ${column} LIKE ANY($1::text[]) FOR UPDATE`,
        [patterns],
      );
      let n = 0;
      for (const r of rows) {
        const next = renameNetoffMarkers(r.v);
        if (next === r.v) continue;
        await qr.manager.query(
          `UPDATE ${table} SET ${column} = $2 WHERE id = $1::uuid`,
          [r.id, next],
        );
        revert.push({ table, column, id: r.id, value: r.v });
        n += 1;
      }
      console.log(`${table}.${column}: ${rows.length} dòng khớp, ${n} đổi`);
    }
    if (!guard.allowed) {
      await qr.rollbackTransaction();
      console.log(`[DRY-RUN] đã ROLLBACK. ${guard.message}`);
      return;
    }
    if (revert.length) {
      const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `revert-rename-markers-${Date.now()}.json`);
      writeFileSync(file, JSON.stringify({ db, revert }, null, 2));
      console.log(`[REVERT] ${file}`);
    }
    await qr.commitTransaction();
    console.log('[APPLY] đã COMMIT.');
  } catch (e) {
    if (qr.isTransactionActive) await qr.rollbackTransaction();
    throw e;
  } finally {
    await qr.release();
    await ds.destroy();
  }
}

main().catch((err) => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
