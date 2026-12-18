/**
 * Kiểm mirror hóa đơn V2 → V1 (plan `invoice-gdt-sync-v2`, Task 4.1.1). Chỉ đọc, không ghi DB.
 * In số hóa đơn mỗi bên, số chỉ có một bên, số lệch cột Cổng quản (hóa đơn, dòng hàng) và checksum.
 * Thoát mã 1 khi có lệch trên tập id chung (để dùng trong kiểm tra sau deploy).
 *
 * Dùng: bun scripts/verify-invoice-mirror.ts .env.demo [--sample=20]
 */
import { Client } from 'pg';

import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../src/common/scripts/load-script-env';
import {
  buildChecksumSql,
  buildInvoiceDriftCountSql,
  buildInvoiceDriftSql,
  buildItemDriftCountSql,
  COUNTS_SQL,
} from '../src/erp-invoices-core/scripts/verify-invoice-mirror.sql';

async function main() {
  const env = resolveScriptEnv();
  const argv = process.argv.slice(2);
  if (!env.explicit)
    throw new Error('Phải chỉ định file env tường minh (vd .env.demo).');
  console.log(describeScriptEnv(env, getWriteGuard(env, [])));
  const sample = Number(
    argv.find((a) => a.startsWith('--sample='))?.slice(9) ?? 20,
  );

  const client = new Client({
    connectionString: env.databaseUrl,
    ssl: env.ssl,
  });
  await client.connect();
  try {
    await client.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');
    const db = (await client.query('SELECT current_database() AS db')).rows[0]
      .db;
    console.log(`[DB] current_database() = ${db} (chỉ đọc)`);

    console.table([(await client.query(COUNTS_SQL)).rows[0]]);
    const invoiceDrift = (await client.query(buildInvoiceDriftCountSql()))
      .rows[0].lech;
    const items = (await client.query(buildItemDriftCountSql())).rows[0];
    const checksum = (await client.query(buildChecksumSql())).rows[0];
    console.table([
      {
        hoa_don_lech: invoiceDrift,
        ...items,
        checksum_khop: checksum.v1 === checksum.v2,
      },
    ]);

    if (invoiceDrift > 0) {
      console.log(`Mẫu ${sample} hóa đơn lệch:`);
      console.table(
        (await client.query(buildInvoiceDriftSql(), [sample])).rows,
      );
    }
    const drift =
      invoiceDrift +
      items.dong_thieu_o_v1 +
      items.dong_thua_o_v1 +
      items.dong_lech;
    console.log(
      drift === 0
        ? 'KẾT QUẢ: khớp trên tập id chung.'
        : `KẾT QUẢ: lệch ${drift} chỗ.`,
    );
    if (drift > 0) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
