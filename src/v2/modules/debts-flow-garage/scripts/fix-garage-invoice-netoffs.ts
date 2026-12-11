/**
 * Plan B (KINDU-3940): sửa cấn trừ HĐ ↔ sao kê cho phiếu garage trước 07/2026 theo
 * `INVOICE_NETOFF_FIX_SETS[--set]` (mặc định `main`, đợt WO: `--set=wo`). Chỉ thêm/xóa dòng `erp_invoice_voucher_netoff`, không tạo phiếu thu.
 * Chặn cấn trừ vào HĐ bị thay thế/bị hủy, sao kê vay vốn, và vượt tổng HĐ hoặc sao kê.
 *
 * Dry-run (mặc định) chạy trong transaction rồi ROLLBACK. Ghi thật: `--apply --confirm=<tên DB>`.
 * Dòng bị xóa ghi ở `backups/garage-debts-cleanup/revert-invoice-netoff-<giờ>.json`.
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-invoice-netoffs.ts .env.greenway-production
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { DataSource, type EntityManager } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import { isBankLoanCounterparty } from '../../../../common/utils/bank-loan-counterparty';
import {
  buildNetoffNotes,
  invoiceKey,
  NETOFF_FIX_WO_MARKER,
  planNetoffFix,
  type NetoffFixFacts,
} from '../helpers/garage-invoice-netoff-fix.plan';
import {
  INVOICE_NETOFF_FIX_SETS,
  NETOFF_FIX_NOTE_MARKERS,
  NETOFF_FIX_SETS_WITHOUT_NOTES,
} from '../helpers/garage-invoice-netoff-fix.targets';
import {
  mergeMarkedNote,
  removeMarkedNote,
} from '../helpers/garage-plan-b-links';
import { DEDUCTIBLE_1080_MARKER } from '../helpers/garage-deductible-1080-notes';

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) throw new Error('Chỉ định file env tường minh');

const setName =
  argv.find((a) => a.startsWith('--set='))?.slice('--set='.length) ?? 'main';
const TARGETS = INVOICE_NETOFF_FIX_SETS[setName];
if (!TARGETS)
  throw new Error(
    `--set=${setName} không hợp lệ (${Object.keys(INVOICE_NETOFF_FIX_SETS).join(', ')})`,
  );

type Row = Record<string, any>;
const money = (n: number): string => Math.round(n).toLocaleString('vi-VN');

async function loadFacts(
  ds: Pick<EntityManager, 'query'>,
): Promise<NetoffFixFacts> {
  const targets = TARGETS;
  const invRows: Row[] = await ds.query(
    `SELECT i.id::text AS id, i.serial_no, i.invoice_no, i.total_amount::float AS total,
            i.tax_invoice_status::int AS status,
            COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n WHERE n.invoice_id = i.id), 0)::float AS netoff
     FROM erp_invoices i
     WHERE i.direction = 'OUT' AND i.is_deleted = false
       AND (i.serial_no || '-' || i.invoice_no) = ANY($1::text[])
     FOR UPDATE OF i`,
    [[...new Set(targets.map((t) => invoiceKey(t.serialNo, t.invoiceNo)))]],
  );
  const bankRows: Row[] = await ds.query(
    `SELECT b.id::text AS id, b.reference_number AS ref, b.credit_amount::float AS credit,
            b.description, b.correspondent_name, b.correspondent_account,
            COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n WHERE n.bank_transaction_id = b.id), 0)::float AS netoff
     FROM erp_bank_transactions b
     WHERE b.is_deleted = false AND b.reference_number = ANY($1::text[])
     FOR UPDATE OF b`,
    [[...new Set(targets.map((t) => t.bankRef))]],
  );
  const facts: NetoffFixFacts = {
    invoices: new Map(),
    banks: new Map(),
    existing: new Map(),
  };
  for (const r of invRows) {
    const k = invoiceKey(r.serial_no, r.invoice_no);
    if (facts.invoices.has(k)) throw new Error(`HĐ ${k} trùng nhiều dòng`);
    facts.invoices.set(k, {
      id: r.id,
      total: r.total,
      status: r.status,
      netoff: r.netoff,
    });
  }
  for (const r of bankRows) {
    if (facts.banks.has(r.ref))
      throw new Error(`Sao kê ${r.ref} trùng nhiều dòng`);
    facts.banks.set(r.ref, {
      id: r.id,
      credit: r.credit,
      netoff: r.netoff,
      isLoan: isBankLoanCounterparty({
        description: r.description,
        correspondentName: r.correspondent_name,
        correspondentAccount: r.correspondent_account,
      }),
    });
  }
  const existing: Row[] = await ds.query(
    `SELECT (i.serial_no || '-' || i.invoice_no) AS ik, b.reference_number AS ref, SUM(n.net_off_amount)::float AS amount
     FROM erp_invoice_voucher_netoff n
     JOIN erp_invoices i ON i.id = n.invoice_id
     JOIN erp_bank_transactions b ON b.id = n.bank_transaction_id
     WHERE i.id = ANY($1::uuid[]) AND b.id = ANY($2::uuid[])
     GROUP BY 1, 2`,
    [invRows.map((r) => r.id), bankRows.map((r) => r.id)],
  );
  for (const r of existing) facts.existing.set(`${r.ik}|${r.ref}`, r.amount);
  return facts;
}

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
    const facts = await loadFacts(qr.manager);
    const plan = planNetoffFix(TARGETS, facts);
    const revert: Row[] = [];

    for (const step of plan.steps) {
      const t = step.target;
      const head = `${step.kind.padEnd(6)} HĐ ${t.invoiceNo} ↔ ${t.bankRef} ${money(t.amount)}`;
      if (step.kind === 'SKIP') {
        console.log(`${head} (${step.note})`);
        continue;
      }
      if (step.kind === 'DELETE') {
        // TypeORM trả DELETE ... RETURNING dạng [các dòng, số dòng]; chỉ lấy các dòng.
        const res = await qr.manager.query(
          `DELETE FROM erp_invoice_voucher_netoff WHERE invoice_id = $1::uuid AND bank_transaction_id = $2::uuid RETURNING *`,
          [step.invoiceId, step.bankId],
        );
        const rows: Row[] = Array.isArray(res[0]) ? res[0] : res;
        revert.push(...rows.map((r) => ({ kind: 'DELETED', row: r })));
      } else {
        const [row]: Row[] = await qr.manager.query(
          `INSERT INTO erp_invoice_voucher_netoff (invoice_id, bank_transaction_id, net_off_amount)
           VALUES ($1::uuid, $2::uuid, $3::numeric) RETURNING id::text AS id`,
          [step.invoiceId, step.bankId, t.amount],
        );
        revert.push({ kind: 'INSERTED', id: row.id });
      }
      console.log(`${head}  [${t.reason}]`);
    }
    if (plan.errors.length) {
      plan.errors.forEach((e) => console.log(`[LỖI] ${e}`));
      throw new Error(`${plan.errors.length} lỗi, không ghi`);
    }

    // Đợt có ghi chú (set khác main): ghi dấu nối trên HĐ và sao kê trong cùng transaction.
    let notesChanged = 0;
    if (!NETOFF_FIX_SETS_WITHOUT_NOTES.includes(setName)) {
      const marker = NETOFF_FIX_NOTE_MARKERS[setName] ?? NETOFF_FIX_WO_MARKER;
      const notes = buildNetoffNotes(TARGETS);
      for (const [key, text] of notes.invoices) {
        const f = facts.invoices.get(key)!;
        const [r]: Row[] = await qr.manager.query(
          `SELECT notes FROM erp_invoices WHERE id = $1::uuid`,
          [f.id],
        );
        const next = mergeMarkedNote(r.notes, text, marker);
        if (next !== r.notes) {
          await qr.manager.query(
            `UPDATE erp_invoices SET notes = $2, updated_at = now() WHERE id = $1::uuid`,
            [f.id, next],
          );
          revert.push({ table: 'erp_invoices', id: f.id, notes: r.notes });
          notesChanged += 1;
        }
      }
      for (const [ref, text] of notes.banks) {
        const f = facts.banks.get(ref)!;
        const [r]: Row[] = await qr.manager.query(
          `SELECT note FROM erp_bank_transactions WHERE id = $1::uuid`,
          [f.id],
        );
        const next = mergeMarkedNote(
          removeMarkedNote(r.note, DEDUCTIBLE_1080_MARKER),
          text,
          marker,
        );
        if (next !== r.note) {
          await qr.manager.query(
            `UPDATE erp_bank_transactions SET note = $2, updated_at = now() WHERE id = $1::uuid`,
            [f.id, next],
          );
          revert.push({
            table: 'erp_bank_transactions',
            id: f.id,
            note: r.note,
          });
          notesChanged += 1;
        }
      }
    }

    // Set không ghi chú (trừ main): xóa dòng `[Cấn trừ đợt 2 - 1080]` "chưa cấn trừ" còn trên sao kê vừa cấn trừ.
    if (NETOFF_FIX_SETS_WITHOUT_NOTES.includes(setName) && setName !== 'main') {
      for (const ref of new Set(TARGETS.map((t) => t.bankRef))) {
        const f = facts.banks.get(ref)!;
        const [r]: Row[] = await qr.manager.query(
          `SELECT note FROM erp_bank_transactions WHERE id = $1::uuid`,
          [f.id],
        );
        const next = removeMarkedNote(r.note, DEDUCTIBLE_1080_MARKER);
        if (next !== (r.note || null)) {
          await qr.manager.query(
            `UPDATE erp_bank_transactions SET note = $2, updated_at = now() WHERE id = $1::uuid`,
            [f.id, next],
          );
          revert.push({
            table: 'erp_bank_transactions',
            id: f.id,
            note: r.note,
          });
          notesChanged += 1;
        }
      }
    }

    const after: Row[] = await qr.manager.query(
      `SELECT x.kind, x.k, x.total::float AS total, x.netoff::float AS netoff FROM (
         SELECT 'HĐ' AS kind, i.invoice_no AS k, i.total_amount AS total,
                COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n WHERE n.invoice_id = i.id), 0) AS netoff
         FROM erp_invoices i WHERE i.id = ANY($1::uuid[])
         UNION ALL
         SELECT 'SK', b.reference_number, b.credit_amount,
                COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n WHERE n.bank_transaction_id = b.id), 0)
         FROM erp_bank_transactions b WHERE b.id = ANY($2::uuid[])) x ORDER BY 1, 2`,
      [
        [...facts.invoices.values()].map((v) => v.id),
        [...facts.banks.values()].map((v) => v.id),
      ],
    );
    console.log('\nSAU KHI SỬA (cấn trừ / tổng):');
    for (const r of after)
      console.log(
        `  ${r.kind} ${String(r.k).padEnd(20)} ${money(r.netoff)} / ${money(r.total)}`,
      );
    const changed = plan.steps.filter((s) => s.kind !== 'SKIP').length;
    console.log(
      `\nTỔNG: ${changed} thay đổi, ${plan.steps.length - changed} bỏ qua, ${notesChanged} ghi chú.`,
    );

    if (!guard.allowed) {
      await qr.rollbackTransaction();
      console.log(`[DRY-RUN] đã ROLLBACK. ${guard.message}`);
      return;
    }
    if (changed + notesChanged) {
      const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
      mkdirSync(dir, { recursive: true });
      const file = join(
        dir,
        `revert-invoice-netoff-${setName}-${Date.now()}.json`,
      );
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
