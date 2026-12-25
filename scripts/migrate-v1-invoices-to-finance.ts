/**
 * Migrate hóa đơn V1 sang bảng V2 riêng, giữ nguyên id (Phase 1, plan `invoice-gdt-sync-v2`).
 * Thứ tự: finance_invoices → finance_invoice_items → finance_invoice_adjustments, một transaction.
 * Dòng đã có ở V2 cùng id giữ nguyên. Sau khi chép, kiểm lại FK `cashflow_invoice_links.invoice_id`
 * (tạo NOT VALID) nếu không còn liên kết mồ côi. Id đã chép ghi ra file log để hoàn tác.
 *
 * Dùng: bun scripts/migrate-v1-invoices-to-finance.ts .env.demo                 (dry-run)
 *       bun scripts/migrate-v1-invoices-to-finance.ts .env.demo --apply         (ghi)
 *       ... .env.greenway-production --apply --confirm=<tên DB>                 (production)
 *       --from=2025-01-01 --to=2025-12-31  chỉ chép hóa đơn trong khoảng ngày (tính cả hai đầu)
 *       --log=<file.json>  nơi ghi id đã chép (mặc định thư mục tạm của hệ điều hành)
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { Client } from 'pg';

import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../src/common/scripts/load-script-env';
import {
  buildCopySql,
  buildCountSql,
  COMMON_COLUMNS_SQL,
  FILL_STEPS,
  IDENTITY_CONFLICT_SQL,
  type InvoiceDateRange,
  LINKS_FK_NAME,
  LINKS_FK_STATE_SQL,
  LINKS_ORPHAN_SQL,
  MIGRATION_TABLES,
  NETOFF_ORPHAN_SQL,
  parseDateRange,
  SYNC_LOCK_SQL,
  VALIDATE_LINKS_FK_SQL,
} from '../src/erp-invoices-core/scripts/migrate-v1-invoices-to-finance.sql';

type Pg = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
};

async function counts(client: Pg, range: InvoiceDateRange) {
  const rows: Record<string, unknown>[] = [];
  for (const table of MIGRATION_TABLES) {
    const r = (await client.query(buildCountSql(table, range))).rows[0];
    rows.push({ bang: table.target, ...r });
  }
  return rows;
}

async function orphans(client: Pg) {
  const links = (await client.query(LINKS_ORPHAN_SQL)).rows[0].orphan;
  const netoff = (await client.query(NETOFF_ORPHAN_SQL)).rows[0].orphan;
  return { lien_ket_mo_coi: links, phan_bo_can_tru_mo_coi: netoff };
}

async function main() {
  const env = resolveScriptEnv();
  const argv = process.argv.slice(2);
  if (!env.explicit) {
    throw new Error('Phải chỉ định file env tường minh (vd .env.demo).');
  }
  const guard = getWriteGuard(env, argv);
  const range = parseDateRange(argv);
  console.log(describeScriptEnv(env, guard));
  if (guard.apply && !guard.allowed) throw new Error(guard.message);

  const client = new Client({
    connectionString: env.databaseUrl,
    ssl: env.ssl,
  });
  await client.connect();
  try {
    const db = (await client.query('SELECT current_database() AS db')).rows[0]
      .db;
    console.log(`[DB] current_database() = ${db}`);

    console.log(
      `Ngày hóa đơn: ${range.from ?? 'đầu'} đến ${range.to ?? 'cuối'}`,
    );
    console.log('Trước:');
    console.table(await counts(client, range));
    console.table([await orphans(client)]);

    const conflicts = (await client.query(IDENTITY_CONFLICT_SQL)).rows;
    if (conflicts.length) {
      console.log(
        `Cảnh báo: ${conflicts.length} hóa đơn V2 trùng khóa định danh với hóa đơn V1 khác id (sẽ thành 2 bản ghi):`,
      );
      console.table(conflicts);
    }

    await client.query('BEGIN');
    if (!(await client.query(SYNC_LOCK_SQL)).rows[0].ok) {
      throw new Error(
        'Đang có lượt đồng bộ Cổng hóa đơn, chờ xong rồi chạy lại.',
      );
    }
    const copied: Record<string, string[]> = {};
    for (const table of MIGRATION_TABLES) {
      const columns = (
        await client.query(COMMON_COLUMNS_SQL, [table.source, table.target])
      ).rows.map((r: { column_name: string }) => r.column_name);
      const res = await client.query(buildCopySql(table, columns, range), []);
      copied[table.key] = res.rows.map((r: { id: string }) => r.id);
      console.log(
        `Chép ${table.target}: ${copied[table.key].length} dòng (${columns.length} cột)`,
      );
    }

    for (const step of FILL_STEPS) {
      const res = await client.query(step.sql, [copied[step.key]]);
      console.log(`Điền ${step.label}: ${res.rowCount ?? 0} dòng`);
    }

    const after = await orphans(client);
    const fkValid = (await client.query(LINKS_FK_STATE_SQL, [LINKS_FK_NAME]))
      .rows[0]?.convalidated;
    if (fkValid === false && after.lien_ket_mo_coi === 0) {
      await client.query(VALIDATE_LINKS_FK_SQL);
      console.log(`VALIDATE CONSTRAINT ${LINKS_FK_NAME}: OK`);
    } else if (fkValid === false) {
      console.log(
        `Giữ ${LINKS_FK_NAME} NOT VALID: còn ${after.lien_ket_mo_coi} liên kết trỏ hóa đơn không có ở V2.`,
      );
    }

    console.log('Sau (trong transaction):');
    console.table(await counts(client, range));
    console.table([after]);

    if (!guard.allowed) {
      await client.query('ROLLBACK');
      console.log('DRY-RUN: đã ROLLBACK, không ghi gì.');
      return;
    }
    await client.query('COMMIT');

    const logFile =
      argv.find((a) => a.startsWith('--log='))?.slice(6) ||
      path.join(os.tmpdir(), `migrate-v1-invoices-${db}-${Date.now()}.json`);
    fs.writeFileSync(
      logFile,
      JSON.stringify(
        { db, at: new Date().toISOString(), range, copied },
        null,
        2,
      ),
    );
    console.log(`COMMIT xong. Id đã chép ghi tại: ${logFile}`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
