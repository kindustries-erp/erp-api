/**
 * Plan B (KINDU-3940): ghi chú và nối HĐ ↔ sao kê ↔ phiếu dịch vụ theo `garage-plan-b-links.ts`.
 *  - HĐ: `notes` (dòng `[Cấn trừ đợt 2]`), `settlement_order` = mã phiếu, thêm `kgara_case_linked_invoice` (OUT) nếu chưa có.
 *  - Sao kê: `note` (dòng `[Cấn trừ đợt 2]`).
 * Không đụng cấn trừ (đã chạy `fix-garage-invoice-netoffs.ts`). Không gắn HĐ bị thay thế vào phiếu.
 *
 * Dry-run (mặc định) chạy trong transaction rồi ROLLBACK. Ghi thật: `--apply --confirm=<tên DB>`.
 * Giá trị cũ ghi ở `backups/garage-debts-cleanup/revert-plan-b-links-<giờ>.json`.
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/link-garage-plan-b-records.ts .env.greenway-production
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import { NETOFF_BLOCKED_INVOICE_STATUSES } from '../helpers/garage-invoice-netoff-fix.plan';
import {
  mergeMarkedNote,
  PLAN_B_BANK_NOTES,
  PLAN_B_INVOICE_LINKS,
} from '../helpers/garage-plan-b-links';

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

    for (const l of PLAN_B_INVOICE_LINKS) {
      const [inv]: Row[] = await m.query(
        `SELECT id::text AS id, notes, settlement_order, tax_invoice_status::int AS status
         FROM erp_invoices WHERE direction = 'OUT' AND is_deleted = false AND serial_no = $1 AND invoice_no = $2
         FOR UPDATE`,
        [l.serialNo, l.invoiceNo],
      );
      const [kc]: Row[] = await m.query(
        `SELECT id::text AS id FROM kgara_cases WHERE so_chung_tu = $1`,
        [l.caseCode],
      );
      if (!inv) throw new Error(`HĐ ${l.invoiceNo}: không tìm thấy`);
      if (!kc) throw new Error(`Phiếu ${l.caseCode}: không tìm thấy`);
      const notes = mergeMarkedNote(inv.notes, l.note);
      const parts: string[] = [];
      if (notes !== inv.notes) parts.push('ghi chú');
      if (inv.settlement_order !== l.caseCode)
        parts.push(
          `số phiếu QT ${inv.settlement_order ?? '∅'} → ${l.caseCode}`,
        );
      if (parts.length) {
        await m.query(
          `UPDATE erp_invoices SET notes = $2, settlement_order = $3, updated_at = now() WHERE id = $1::uuid`,
          [inv.id, notes, l.caseCode],
        );
        revert.push({
          table: 'erp_invoices',
          id: inv.id,
          notes: inv.notes,
          settlement_order: inv.settlement_order,
        });
      }
      const blocked = (
        NETOFF_BLOCKED_INVOICE_STATUSES as readonly number[]
      ).includes(inv.status);
      const [link]: Row[] = await m.query(
        `SELECT id::text AS id FROM kgara_case_linked_invoice WHERE "caseDbId" = $1::uuid AND "invoiceId" = $2::uuid`,
        [kc.id, inv.id],
      );
      if (!link && !blocked) {
        const [other]: Row[] = await m.query(
          `SELECT k.so_chung_tu FROM kgara_case_linked_invoice x JOIN kgara_cases k ON k.id = x."caseDbId" WHERE x."invoiceId" = $1::uuid`,
          [inv.id],
        );
        if (other)
          throw new Error(
            `HĐ ${l.invoiceNo} đang nối phiếu ${other.so_chung_tu}`,
          );
        const [ins]: Row[] = await m.query(
          `INSERT INTO kgara_case_linked_invoice ("caseDbId", "invoiceId", "linkType", note, "createdAt", "updatedAt")
           VALUES ($1::uuid, $2::uuid, 'OUT', $3, now(), now()) RETURNING id::text AS id`,
          [kc.id, inv.id, `Cấn trừ đợt 2 10/12/2026: ${l.note}`],
        );
        revert.push({ table: 'kgara_case_linked_invoice', insertedId: ins.id });
        parts.push('nối phiếu');
      }
      if (parts.length) changes += 1;
      console.log(
        `HĐ ${l.invoiceNo.padEnd(5)} ↔ ${l.caseCode.padEnd(22)} ${parts.length ? parts.join(', ') : '(không đổi)'}${blocked ? ' [HĐ bị thay thế: không nối phiếu]' : ''}`,
      );
    }

    for (const b of PLAN_B_BANK_NOTES) {
      const [bank]: Row[] = await m.query(
        `SELECT id::text AS id, note FROM erp_bank_transactions WHERE reference_number = $1 AND is_deleted = false FOR UPDATE`,
        [b.bankRef],
      );
      if (!bank) throw new Error(`Sao kê ${b.bankRef}: không tìm thấy`);
      const note = mergeMarkedNote(bank.note, b.note);
      if (note !== bank.note) {
        await m.query(
          `UPDATE erp_bank_transactions SET note = $2, updated_at = now() WHERE id = $1::uuid`,
          [bank.id, note],
        );
        revert.push({
          table: 'erp_bank_transactions',
          id: bank.id,
          note: bank.note,
        });
        changes += 1;
      }
      console.log(
        `SK ${b.bankRef.padEnd(22)} ${note !== bank.note ? 'ghi chú' : '(không đổi)'}`,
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
      const file = join(dir, `revert-plan-b-links-${Date.now()}.json`);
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
