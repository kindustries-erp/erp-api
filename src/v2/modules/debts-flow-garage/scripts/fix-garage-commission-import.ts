/**
 * fix-garage-commission-import.ts — bước `import`: nạp file danh sách kiểm kế toán đã điền
 * (`helpers/legacy-commission-import.plan.ts`). Ghi khoản `WITHIN_PAID`/`OUTSIDE` nguồn `ACCOUNTANT_LIST`
 * vào `commission_settlements_garage` với một `batch_id`; không tạo phiếu chi, không đổi quỹ, P&L hay sổ nợ
 * (sổ nợ dựng lại ở bước `ledger`). Chạy lại được khi kế toán gửi đợt sau: loại đã nạp hoặc đã xong thì bỏ qua.
 *
 * Mặc định DRY-RUN. Ghi: `--apply --confirm=<tên DB> --expect-inserts=<n> --expect-amount=<tổng>`. Còn dòng bị
 * từ chối thì không ghi. Hoàn tác: `fix-garage-commission-revert.ts --batch=<batch_id>`.
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-commission-import.ts .env.greenway-staging --file=<xlsx>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { GARAGE_DEBT_BASELINE_DATE as BASELINE } from '../../debts-garage/helpers/garage-debt-sql.helper';
import {
  argValue,
  assertExpectations,
  CommissionFixGuardError,
} from '../helpers/fix-garage-commission.guard';
import {
  IMPORT_REJECTS,
  planImport,
} from '../helpers/legacy-commission-import.plan';
import { readReviewWorkbook } from '../helpers/legacy-commission-review.xlsx';
import { classifyLegacyCommissionCase } from '../helpers/legacy-commission-split.plan';
import {
  ACTIVE_ACCOUNTANT_SQL,
  INSERT_ACCOUNTANT_SQL,
  LEGACY_SPLIT_CASES_SQL,
  toLegacySplitCase,
} from '../helpers/legacy-commission-split.source';
import { runCommissionFixStep } from './fix-garage-commission.session';

const fmt = (n: number) => n.toLocaleString('vi-VN');

void runCommissionFixStep('import', async (ctx) => {
  const file = argValue(ctx.argv, 'file');
  if (!file) throw new CommissionFixGuardError('Cần --file=<xlsx đã điền>.');
  const sheet = await readReviewWorkbook(readFileSync(resolve(file)));
  const decisions = (await ctx.query(LEGACY_SPLIT_CASES_SQL))
    .map(toLegacySplitCase)
    .flatMap((c) => classifyLegacyCommissionCase(c, BASELINE));
  const imported = new Set(
    (
      await ctx.query<{ case_id: string; type: string }>(ACTIVE_ACCOUNTANT_SQL)
    ).map((r) => `${r.case_id}|${r.type}`),
  );
  const items = planImport(sheet, decisions, imported);

  console.log(`File: ${resolve(file)} (${sheet.length} dòng)`);
  const counts = new Map<string, number>();
  items.forEach((i) => counts.set(i.status, (counts.get(i.status) ?? 0) + 1));
  console.log('Theo kết quả:', Object.fromEntries(counts));
  const shown = items.filter((i) => i.status !== 'UNPAID');
  if (shown.length) {
    console.table(
      shown.map((i) => ({
        Dòng: i.sheet.row,
        'Mã phiếu': i.sheet.code,
        Loại: i.sheet.type || '-',
        'Kết quả file': i.sheet.outcome,
        'Xử lý': i.status,
        Cách: i.insert?.method ?? '',
        'Số tiền': i.insert ? fmt(i.insert.amount) : '',
      })),
    );
  }
  const inserts = items.flatMap((i) => (i.insert ? [i.insert] : []));
  const rejected = items.filter((i) => IMPORT_REJECTS.includes(i.status));
  const amount = inserts.reduce((s, i) => s + i.amount, 0);
  console.log(
    `Sẽ ghi: ${inserts.length} khoản, ${fmt(amount)}. Từ chối: ${rejected.length}.`,
  );
  console.log(
    `Cờ ghi: --expect-inserts=${inserts.length} --expect-amount=${amount}`,
  );
  if (!ctx.mode.write) return;
  if (rejected.length) {
    throw new CommissionFixGuardError(
      `Còn ${rejected.length} dòng bị từ chối (dòng ${rejected.map((r) => r.sheet.row).join(', ')}); sửa file rồi chạy lại.`,
    );
  }
  assertExpectations(ctx.argv, { inserts: inserts.length, amount });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const batchId = `import-${stamp}`;
  let written = 0;
  for (const i of inserts) {
    const rows = await ctx.query(INSERT_ACCOUNTANT_SQL, [
      i.caseId,
      i.type,
      i.amount,
      i.method,
      i.paidDate,
      i.note,
      batchId,
      'script:fix-garage-commission-import',
    ]);
    written += rows.length;
  }
  if (written !== inserts.length) {
    throw new Error(
      `Ghi được ${written}/${inserts.length} khoản (có khoản ghi đồng thời?); đã hủy.`,
    );
  }
  const outDir = resolve(
    argValue(ctx.argv, 'out-dir') ??
      join('backups', 'garage-commission', `${ctx.db}-${stamp}`),
  );
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, 'import-batch.json'),
    JSON.stringify({ database: ctx.db, batchId, file, inserts }, null, 2),
  );
  console.log(`batch_id = ${batchId}. Chạy bước ledger sau bước này.`);
});
