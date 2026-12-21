/**
 * Điền số và ký hiệu hóa đơn gốc cho hóa đơn thay thế, điều chỉnh đã nêu trong nội dung nhưng trường còn trống.
 * Chỉ điền hai trường đó ở `finance_invoices` và mirror sang V1; không đổi trạng thái hóa đơn, không tự ghép.
 *
 * Dùng: bun scripts/backfill-related-invoice-from-text.ts .env.demo            (chỉ xem)
 *       bun scripts/backfill-related-invoice-from-text.ts .env.demo --apply    (ghi)
 *       ... .env.greenway-production --apply --confirm=<tên DB>                (production)
 */
import { Client } from 'pg';
import type { EntityManager } from 'typeorm';

import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../src/common/scripts/load-script-env';
import {
  FILL_RELATED_SQL,
  MISSING_RELATED_SQL,
  planRelatedFills,
} from '../src/v2/modules/invoices-finance/helpers/related-invoice-backfill.helper';
import { LegacyInvoiceMirror } from '../src/v2/modules/invoices-finance/legacy-mirror/legacy-invoice-mirror';

async function main() {
  const env = resolveScriptEnv();
  if (!env.explicit)
    throw new Error('Phải chỉ định file env tường minh (vd .env.demo).');
  const guard = getWriteGuard(env, process.argv.slice(2));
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

    const rows = (await client.query(MISSING_RELATED_SQL)).rows;
    const fills = planRelatedFills(rows);
    console.log(
      `${rows.length} hóa đơn thay thế, điều chỉnh chưa có hóa đơn gốc; đọc được ${fills.length}:`,
    );
    console.table(fills.map(({ id: _id, ...fill }) => fill));
    if (!guard.allowed) {
      console.log('CHỈ XEM: không ghi gì. Thêm --apply để ghi.');
      return;
    }

    await client.query('BEGIN');
    const done: string[] = [];
    for (const fill of fills) {
      const res = await client.query(FILL_RELATED_SQL, [
        fill.id,
        fill.relatedInvoiceNo,
        fill.relatedSerialNo,
      ]);
      if (res.rowCount) done.push(fill.id);
    }
    const manager = {
      query: async (sql: string, params?: unknown[]) =>
        (await client.query(sql, params)).rows as unknown[],
    } as unknown as EntityManager;
    await new LegacyInvoiceMirror().mirror(manager, done);
    await client.query('COMMIT');
    console.log(`COMMIT xong: đã điền ${done.length} hóa đơn.`);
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
