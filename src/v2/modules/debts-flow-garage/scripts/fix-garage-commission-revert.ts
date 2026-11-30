/**
 * fix-garage-commission-revert.ts — hoàn tác một đợt `split` hoặc `import`: xóa mềm mọi khoản còn hiệu lực
 * của `batch_id` trong `commission_settlements_garage`. Không đụng phiếu chi; sổ nợ dựng lại ở bước `ledger`.
 *
 * Mặc định DRY-RUN (liệt kê khoản sẽ xóa). Ghi: `--apply --confirm=<tên DB> --expect-rows=<n> --expect-amount=<tổng>`.
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-commission-revert.ts .env.greenway-staging --batch=<batch_id>
 */
import {
  argValue,
  assertExpectations,
  CommissionFixGuardError,
} from '../helpers/fix-garage-commission.guard';
import {
  BATCH_ROWS_SQL,
  SOFT_DELETE_BATCH_SQL,
} from '../helpers/legacy-commission-split.source';
import { runCommissionFixStep } from './fix-garage-commission.session';

const BATCH_PATTERN = /^(split|import)-[0-9TZ-]+$/;

/** `manager.query` trả `[rows, số dòng]` với UPDATE/DELETE. */
const rowsOf = (res: unknown[]): unknown[] =>
  Array.isArray(res[0]) ? (res[0] as unknown[]) : res;

void runCommissionFixStep('revert', async (ctx) => {
  const batch = argValue(ctx.argv, 'batch');
  if (!batch || !BATCH_PATTERN.test(batch)) {
    throw new CommissionFixGuardError(
      'Cần --batch=<split-… | import-…> (lấy từ file split-batch.json / import-batch.json).',
    );
  }
  const rows = await ctx.query<{
    id: string;
    code: string;
    type: string;
    method: string;
    source: string;
    amount: string;
  }>(BATCH_ROWS_SQL, [batch]);
  const amount = rows.reduce((s, r) => s + Number(r.amount), 0);
  console.table(
    rows.map((r) => ({
      'Mã phiếu': r.code,
      Loại: r.type,
      Cách: r.method,
      Nguồn: r.source,
      'Số tiền': Number(r.amount).toLocaleString('vi-VN'),
    })),
  );
  console.log(
    `Batch ${batch}: ${rows.length} khoản còn hiệu lực, ${amount.toLocaleString('vi-VN')}.`,
  );
  console.log(`Cờ ghi: --expect-rows=${rows.length} --expect-amount=${amount}`);
  if (!ctx.mode.write) return;
  assertExpectations(ctx.argv, { rows: rows.length, amount });
  const deleted = rowsOf(await ctx.query(SOFT_DELETE_BATCH_SQL, [batch]));
  if (deleted.length !== rows.length) {
    throw new Error(
      `Xóa mềm ${deleted.length}/${rows.length} khoản (có ghi đồng thời?); đã hủy.`,
    );
  }
  console.log('Đã xóa mềm. Chạy bước ledger sau bước này.');
});
