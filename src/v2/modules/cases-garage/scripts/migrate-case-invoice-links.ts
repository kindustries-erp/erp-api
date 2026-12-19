/**
 * migrate-case-invoice-links.ts (KINDU-5314)
 *
 * Chuyển liên kết hóa đơn của phiếu dịch vụ V1 sang `case_invoice_links_garage`. Phải chạy trước khi deploy bản
 * API có sơ đồ chứng từ đọc V2, nếu không sơ đồ thiếu hóa đơn. Cần hóa đơn V2 đã migrate (cùng id).
 *
 * Mặc định DRY-RUN (chạy trong transaction rồi ROLLBACK). Ghi khi có `--apply --confirm=<tên DB>` ở MỌI DB.
 * Chạy `pg_dump -t case_invoice_links_garage` trước khi ghi. Id đã chép ghi ra `--log=<file>` (chỉ khi ghi) để hoàn tác:
 *   DELETE FROM case_invoice_links_garage WHERE id = ANY(<danh sách id>).
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/cases-garage/scripts/migrate-case-invoice-links.ts --env=.env
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { DataSource } from 'typeorm';

import {
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import { copyCaseInvoiceLinks } from '../legacy-source/legacy-case-invoice-link.source';

const argv = process.argv.slice(2);
const argValue = (name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main(): Promise<void> {
  const env = resolveScriptEnv({ argv });
  if (!env.explicit) {
    throw new Error('Chỉ định file env tường minh, ví dụ --env=.env');
  }
  // Nạp sau khi env đã được resolve, để DataSource đọc đúng DATABASE_URL.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  const qr = ds.createQueryRunner();
  await qr.connect();
  await qr.startTransaction();
  try {
    const [{ db }] = (await qr.manager.query(
      'SELECT current_database() AS db',
    )) as Array<{ db: string }>;
    const allowed =
      getWriteGuard(env, argv).allowed &&
      argValue('confirm') === db &&
      db === env.dbName;
    console.log(`ENV: ${env.envSource} | current_database() = ${db}`);
    console.log(
      `MODE: ${allowed ? 'APPLY (sẽ COMMIT)' : `DRY-RUN (ROLLBACK; ghi cần --apply --confirm=${db})`}`,
    );

    const result = await copyCaseInvoiceLinks(qr.manager);
    console.log(
      `V1 ${result.v1} | V2 trước ${result.before} → sau ${result.after} | chép ${result.copied.length} | loại ${result.skipped.length}`,
    );
    if (result.skipped.length > 0) console.table(result.skipped);

    if (!allowed) {
      await qr.rollbackTransaction();
      console.log('DRY-RUN: đã ROLLBACK, DB không đổi.');
      return;
    }
    const log =
      argValue('log') ??
      path.join(os.tmpdir(), `case-invoice-links-${db}-${Date.now()}.json`);
    fs.writeFileSync(log, JSON.stringify(result.copied, null, 2));
    await qr.commitTransaction();
    console.log(`ĐÃ COMMIT. Id đã chép: ${log}`);
  } catch (err) {
    if (qr.isTransactionActive) await qr.rollbackTransaction();
    throw err;
  } finally {
    await qr.release();
    await ds.destroy();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
