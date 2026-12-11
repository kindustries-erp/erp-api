/**
 * Plan B (KINDU-3940): ghi chú 10 HĐ khấu trừ 1.080.000 chưa có sao kê và 3 dòng sao kê 1.080.000 còn trống
 * theo `garage-deductible-1080-notes.ts`. Chỉ ghi `erp_invoices.notes` và `erp_bank_transactions.note`.
 * Từ chối chạy nếu HĐ đã có cấn trừ (ghi chú "chưa tìm thấy sao kê" sẽ sai) hoặc dòng sao kê đã cấn trừ.
 *
 * Dry-run (mặc định) chạy trong transaction rồi ROLLBACK. Ghi thật: `--apply --confirm=<tên DB>`.
 * Giá trị cũ ghi ở `backups/garage-debts-cleanup/revert-deductible-1080-<giờ>.json`.
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/note-garage-deductible-1080.ts .env.greenway-production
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
  DEDUCTIBLE_1080_MARKER,
  DEDUCTIBLE_BANK_NOTES,
  DEDUCTIBLE_INVOICE_NOTES,
} from '../helpers/garage-deductible-1080-notes';
import { mergeMarkedNote } from '../helpers/garage-plan-b-links';

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) throw new Error('Chỉ định file env tường minh');

type Row = Record<string, any>;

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
    const m = qr.manager;
    const revert: Row[] = [];
    let changes = 0;

    for (const t of DEDUCTIBLE_INVOICE_NOTES) {
      const [row]: Row[] = await m.query(
        `SELECT i.id::text AS id, i.notes, i.total_amount::float AS total, i.tax_invoice_status::int AS status,
           COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n WHERE n.invoice_id = i.id), 0)::float AS netoff
         FROM erp_invoices i
         WHERE i.direction = 'OUT' AND i.is_deleted = false AND i.serial_no = $1 AND i.invoice_no = $2 FOR UPDATE`,
        [t.serialNo, t.invoiceNo],
      );
      if (!row) throw new Error(`HĐ ${t.invoiceNo}: không tìm thấy`);
      if (row.total !== 1080000)
        throw new Error(
          `HĐ ${t.invoiceNo}: tổng ${row.total}, không phải 1.080.000`,
        );
      if (row.netoff > 0)
        throw new Error(
          `HĐ ${t.invoiceNo}: đã có cấn trừ ${row.netoff}, không ghi chú "chưa có sao kê"`,
        );
      const notes = mergeMarkedNote(row.notes, t.note, DEDUCTIBLE_1080_MARKER);
      if (notes !== row.notes) {
        await m.query(
          `UPDATE erp_invoices SET notes = $2, updated_at = now() WHERE id = $1::uuid`,
          [row.id, notes],
        );
        revert.push({ table: 'erp_invoices', id: row.id, notes: row.notes });
        changes += 1;
      }
      console.log(
        `HĐ ${t.invoiceNo.padEnd(5)} ${notes !== row.notes ? 'ghi chú' : '(không đổi)'}`,
      );
    }

    for (const b of DEDUCTIBLE_BANK_NOTES) {
      const [row]: Row[] = await m.query(
        `SELECT t.id::text AS id, t.note, t.credit_amount::float AS credit,
           COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n WHERE n.bank_transaction_id = t.id), 0)::float AS netoff
         FROM erp_bank_transactions t WHERE t.reference_number = $1 AND t.is_deleted = false FOR UPDATE`,
        [b.bankRef],
      );
      if (!row) throw new Error(`Sao kê ${b.bankRef}: không tìm thấy`);
      if (row.credit !== 1080000)
        throw new Error(
          `Sao kê ${b.bankRef}: số tiền ${row.credit}, không phải 1.080.000`,
        );
      if (row.netoff > 0)
        throw new Error(
          `Sao kê ${b.bankRef}: đã cấn trừ ${row.netoff}, không ghi chú "chưa cấn trừ"`,
        );
      const note = mergeMarkedNote(row.note, b.note, DEDUCTIBLE_1080_MARKER);
      if (note !== row.note) {
        await m.query(
          `UPDATE erp_bank_transactions SET note = $2, updated_at = now() WHERE id = $1::uuid`,
          [row.id, note],
        );
        revert.push({
          table: 'erp_bank_transactions',
          id: row.id,
          note: row.note,
        });
        changes += 1;
      }
      console.log(
        `SK ${b.bankRef.padEnd(20)} ${note !== row.note ? 'ghi chú' : '(không đổi)'}`,
      );
    }

    console.log(`\nTỔNG: ${changes} bản ghi đổi.`);
    if (!guard.allowed) {
      await qr.rollbackTransaction();
      console.log(`[DRY-RUN] đã ROLLBACK. ${guard.message}`);
      return;
    }
    if (changes) {
      const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `revert-deductible-1080-${Date.now()}.json`);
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
