/**
 * note-garage-invoice-adjustments.ts — ghi chú "cần lập HĐ điều chỉnh giảm" lên HĐ khách của phiếu có HH chung
 * (Plan A, KINDU-3911). Chỉ ghi cột `finance_invoices.notes`, không đổi số tiền HĐ.
 *
 * Mặc định DRY-RUN (không ghi). `--apply --confirm=<tên DB>` mới ghi; revert JSON ở backups/garage-debts-cleanup/.
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register <script> .env.greenway-production
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { DataSource } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import {
  INVOICE_ADJUSTMENT_TARGETS,
  mergeAdjustmentNote,
} from '../helpers/garage-invoice-adjustment-notes';

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) {
  throw new Error(
    'Chỉ định file env tường minh: .env.<tenant>-<stage> | --env=<file> | --target=<tenant>-<stage>',
  );
}
Object.assign(process.env, scriptEnv.config);

type Row = Record<string, unknown>;

async function main(): Promise<void> {
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  try {
    const [{ current_database: db }] = await ds.query(
      'SELECT current_database()',
    );
    console.log(`[DB] current_database() = ${db}`);

    const plan: Array<{
      id: string;
      invoiceNo: string;
      caseCode: string;
      before: string | null;
      after: string;
    }> = [];
    for (const t of INVOICE_ADJUSTMENT_TARGETS) {
      const [inv] = (await ds.query(
        `SELECT i.id::text AS id, i.total_amount::numeric AS total, i.notes
           FROM finance_invoices i
          WHERE i.invoice_no = $1 AND i.direction = 'OUT' AND i.is_deleted = false
            AND (i.settlement_order = $2
              OR EXISTS (SELECT 1 FROM kgara_case_linked_invoice l
                           JOIN kgara_cases k ON k.id = l."caseDbId" AND k.so_chung_tu = $2
                          WHERE l."invoiceId" = i.id AND l."linkType" = 'OUT'))`,
        [t.invoiceNo, t.caseCode],
      )) as Row[];
      if (!inv) throw new Error(`${t.caseCode}: không thấy HĐ ${t.invoiceNo}`);
      if (Number(inv.total) !== t.invoiceTotal)
        throw new Error(
          `${t.caseCode} HĐ ${t.invoiceNo}: tổng ${String(inv.total)}, mong đợi ${t.invoiceTotal}`,
        );
      const before = (inv.notes as string | null) ?? null;
      plan.push({
        id: String(inv.id),
        invoiceNo: t.invoiceNo,
        caseCode: t.caseCode,
        before,
        after: mergeAdjustmentNote(before, t),
      });
    }
    const todo = plan.filter((p) => p.after !== (p.before ?? ''));
    console.table(
      plan.map((p) => ({
        phiếu: p.caseCode,
        HĐ: p.invoiceNo,
        'đổi?': p.after !== (p.before ?? ''),
        'ghi chú': p.after,
      })),
    );
    console.log(`[PLAN] ${todo.length}/${plan.length} HĐ cần ghi chú`);
    if (!guard.allowed) {
      console.log(`[DRY-RUN] ${guard.message}`);
      return;
    }
    const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
    mkdirSync(dir, { recursive: true });
    const revertFile = join(dir, `revert-invoice-notes-${Date.now()}.json`);
    writeFileSync(
      revertFile,
      JSON.stringify(
        todo.map((p) => ({
          id: p.id,
          invoiceNo: p.invoiceNo,
          notes: p.before,
        })),
        null,
        2,
      ),
    );
    await ds.transaction(async (m) => {
      for (const p of todo) {
        await m.query(
          'UPDATE finance_invoices SET notes = $2, updated_at = now() WHERE id = $1::uuid',
          [p.id, p.after],
        );
      }
    });
    console.log(`[DONE] đã ghi ${todo.length} HĐ. Revert: ${revertFile}`);
  } finally {
    if (ds.isInitialized) await ds.destroy();
  }
}

main().catch((err) => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
