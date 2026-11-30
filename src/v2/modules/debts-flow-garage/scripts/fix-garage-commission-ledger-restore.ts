/**
 * fix-garage-commission-ledger-restore.ts — khôi phục sổ nợ garage về trước bước `ledger` theo file
 * `ledger-old-rows-<db>.json`. Mỗi vụ: xóa mọi dòng `debts_garage` và phân bổ hiện có rồi chèn lại nguyên trạng
 * (cùng id). Chỉ khôi phục vụ có hash sổ nợ hiện tại đúng bằng hash sau bước `ledger`; vụ đã phát sinh gì mới
 * thì không đè và không ghi gì cả (trừ khi `--skip-changed`, khi đó chỉ khôi phục vụ còn nguyên).
 *
 * Mặc định DRY-RUN (chỉ đọc). Ghi: `--apply --confirm=<tên DB> --expect-cases=<n>`.
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-commission-ledger-restore.ts .env.greenway-staging \
 *     --file=backups/garage-commission/<…>/ledger-old-rows-<db>.json
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  argValue,
  assertExpectations,
  CommissionFixGuardError,
} from '../helpers/fix-garage-commission.guard';
import {
  type LedgerBackupCase,
  planLedgerRestore,
} from '../helpers/legacy-commission-ledger.plan';
import {
  currentLedgerHash,
  restoreLedgerCase,
} from './fix-garage-commission.ledger-io';
import { runCommissionFixStep } from './fix-garage-commission.session';

void runCommissionFixStep('ledger-restore', async (ctx) => {
  const file = argValue(ctx.argv, 'file');
  if (!file)
    throw new CommissionFixGuardError('Cần --file=<ledger-old-rows-…json>.');
  const data = JSON.parse(readFileSync(resolve(file), 'utf8')) as {
    database: string;
    cases: LedgerBackupCase[];
  };
  if (data.database !== ctx.db) {
    throw new CommissionFixGuardError(
      `File của ${data.database}, không phải ${ctx.db}.`,
    );
  }
  const hashes = new Map<string, string>();
  for (const c of data.cases) {
    hashes.set(c.caseId, await currentLedgerHash(ctx, c.caseId));
  }
  const plan = planLedgerRestore(data.cases, (id) => hashes.get(id)!);
  console.log(
    `File: ${resolve(file)}. Vụ trong file: ${data.cases.length}. Khôi phục được: ${plan.restorable.length}. Đã đổi sau ledger: ${plan.changed.length}.`,
  );
  if (plan.changed.length) {
    console.log(`Vụ đã đổi: ${plan.changed.map((c) => c.code).join(', ')}`);
  }
  console.log(`Cờ ghi: --expect-cases=${plan.restorable.length}`);
  if (!ctx.mode.write) return;
  if (plan.changed.length && !ctx.argv.includes('--skip-changed')) {
    throw new CommissionFixGuardError(
      'Có vụ đã đổi sau bước ledger; xem lại hoặc thêm --skip-changed để chỉ khôi phục vụ còn nguyên.',
    );
  }
  assertExpectations(ctx.argv, { cases: plan.restorable.length });

  for (const c of plan.restorable) await restoreLedgerCase(ctx, c);
  console.log(`Đã khôi phục ${plan.restorable.length} vụ.`);
});
