/**
 * fix-garage-commission-split.ts — bước `split` (D11, D12).
 *
 * Phân loại hoa hồng theo đơn của dữ liệu cũ (`helpers/legacy-commission-split.plan.ts`), in bảng số,
 * ghi ra thư mục kết quả: `split-decisions.json` (mọi dòng) và `danh-sach-kiem-<db>.xlsx` (sheet cho
 * kế toán điền, sheet chỉ xem các khoản tự tách). Khi ghi: thêm khoản `WITHIN_PAID` nguồn `AUTO_SPLIT`
 * vào `commission_settlements_garage` với một `batch_id`; không đổi phiếu chi, quỹ, P&L hay sổ nợ (sổ nợ
 * dựng lại ở bước `ledger`). Chạy lại không ghi trùng (vụ đã có khoản `AUTO_SPLIT` cùng loại thì bỏ qua).
 *
 * Mặc định DRY-RUN. Ghi: `--apply --confirm=<tên DB> --expect-inserts=<n> --expect-amount=<tổng>`.
 * Tham số: `--out-dir=<thư mục>` (mặc định `backups/garage-commission/<db>-<thời điểm>`).
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-commission-split.ts .env.greenway-staging
 * Hoàn tác: xóa mềm theo `batch_id` (bước `--revert-batch`, task 4.5.2).
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { GARAGE_DEBT_BASELINE_DATE as BASELINE } from '../../debts-garage/helpers/garage-debt-sql.helper';
import {
  argValue,
  assertExpectations,
} from '../helpers/fix-garage-commission.guard';
import { buildReviewWorkbook } from '../helpers/legacy-commission-review.xlsx';
import {
  autoSplitInserts,
  classifyLegacyCommissionCase,
  summarizeSplit,
} from '../helpers/legacy-commission-split.plan';
import {
  ACTIVE_AUTO_SPLIT_SQL,
  INSERT_AUTO_SPLIT_SQL,
  LEGACY_SPLIT_CASES_SQL,
  toLegacySplitCase,
} from '../helpers/legacy-commission-split.source';
import { runCommissionFixStep } from './fix-garage-commission.session';

const fmt = (n: number) =>
  n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

void runCommissionFixStep('split', async ({ client, db, mode, argv }) => {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const batchId = `split-${stamp}`;
  const cases = (await client.query(LEGACY_SPLIT_CASES_SQL)).rows.map(
    toLegacySplitCase,
  );
  const decisions = cases.flatMap((c) =>
    classifyLegacyCommissionCase(c, BASELINE),
  );
  const existing = new Set<string>(
    (await client.query(ACTIVE_AUTO_SPLIT_SQL)).rows.map(
      (r: { case_id: string; type: string }) => `${r.case_id}|${r.type}`,
    ),
  );
  const inserts = autoSplitInserts(decisions, existing);
  const review = decisions.filter((d) => d.status === 'REVIEW');
  const auto = decisions.filter((d) => d.status === 'AUTO_SPLIT');

  console.log(`Vụ có hoa hồng: ${cases.length}. Mốc: ${BASELINE}.`);
  console.table(
    summarizeSplit(decisions).map((r) => ({
      'Trạng thái': r.status,
      Loại: r.type,
      'Số vụ': r.cases,
      'Số tiền': fmt(r.amount),
    })),
  );
  const reasons = new Map<string, number>();
  review.forEach((d) =>
    reasons.set(d.reason!, (reasons.get(d.reason!) ?? 0) + 1),
  );
  console.log('Danh sách kiểm theo lý do:', Object.fromEntries(reasons));

  const amount = inserts.reduce((s, i) => s + i.amount, 0);
  const expectations = { inserts: inserts.length, amount };
  console.log(
    `\nKhoản AUTO_SPLIT sẽ ghi: ${inserts.length}, tổng ${fmt(amount)}` +
      ` (đã có trước: ${existing.size}).`,
  );
  console.log(
    `Cờ ghi: --expect-inserts=${inserts.length} --expect-amount=${amount}`,
  );

  const outDir = resolve(
    argValue(argv, 'out-dir') ??
      join('backups', 'garage-commission', `${db}-${stamp}`),
  );
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, 'split-decisions.json'),
    JSON.stringify(
      {
        database: db,
        baseline: BASELINE,
        batchId,
        write: mode.write,
        decisions,
      },
      null,
      2,
    ),
  );
  const xlsx = join(outDir, `danh-sach-kiem-${db}.xlsx`);
  writeFileSync(
    xlsx,
    await buildReviewWorkbook(
      review,
      { database: db, batchId, createdAt: new Date().toISOString() },
      auto,
    ),
  );
  console.log(
    `Kết quả: ${outDir}\nDanh sách kiểm: ${xlsx} (${review.length} dòng)`,
  );

  if (!mode.write) return;
  assertExpectations(argv, expectations);
  let written = 0;
  for (const i of inserts) {
    const res = await client.query(INSERT_AUTO_SPLIT_SQL, [
      i.caseId,
      i.type,
      i.amount,
      'D12: phiếu đã trả hết, hoa hồng nằm trong tiền chi thường',
      batchId,
      'script:fix-garage-commission-split',
    ]);
    written += res.rowCount ?? 0;
  }
  if (written !== inserts.length) {
    throw new Error(
      `Ghi được ${written}/${inserts.length} khoản (có khoản ghi đồng thời?); đã hủy.`,
    );
  }
  writeFileSync(
    join(outDir, 'split-batch.json'),
    JSON.stringify({ database: db, batchId, inserts }, null, 2),
  );
  console.log(`batch_id = ${batchId}`);
});
