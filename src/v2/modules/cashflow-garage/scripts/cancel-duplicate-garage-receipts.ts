/**
 * cancel-duplicate-garage-receipts.ts (KINDU-3514, plan garage-debts-cleanup, Nhóm 1A)
 *
 * Hủy (CANCELLED, không xóa cứng) các phiếu thu/chi garage ghi trùng trong danh sách đã duyệt
 * (`helpers/garage-duplicate-receipts.targets.ts`) qua `GarageDebtsFlowService.changeVoucherStatus`
 * (đảo phân bổ nếu có).
 *
 * Mặc định DRY-RUN (chỉ đọc). `--apply` mới ghi; DB production cần thêm `--confirm=<tên DB>`.
 * Env tường minh (`load-script-env.ts`), ví dụ:
 *   bun run ts-node -r tsconfig-paths/register src/v2/modul./scripts/cancel-duplicate-garage-receipts.ts \
 *     --target=greenway-production [--apply --confirm=erp_greenway_production]
 *
 * Trước khi ghi, ghi file revert `backups/garage-debts-cleanup/revert-cancel-<giờ>.json` (id, mã, trạng thái cũ).
 * Khôi phục: `changeVoucherStatus(undefined, id, <trạng thái cũ>, internalFlowMeta(null))` cho từng dòng.
 */
import { type FlowCommandMeta, internalFlowMeta } from '@/v2/core/flows/base';
import { mkdirSync, writeFileSync } from 'fs';
import type { DataSource } from 'typeorm';
import { join } from 'path';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import {
  planDuplicateCancellations,
  type CancelPlanItem,
  type VoucherRow,
} from '../helpers/garage-duplicate-receipts.plan';
import { DUPLICATE_RECEIPT_TARGETS } from '../helpers/garage-duplicate-receipts.targets';

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) {
  throw new Error(
    'Chỉ định file env tường minh: .env.<tenant>-<stage> | --env=<file> | --target=<tenant>-<stage>',
  );
}
Object.assign(process.env, scriptEnv.config);

const VOUCHER_SQL = `
SELECT v.id::text AS id, v.voucher_code, v.voucher_type, v.status,
       v.amount::numeric AS amount, v.is_deleted, c.case_code, c.status AS case_status,
       v.cashflow_management_id::text AS cashflow_management_id
FROM cashflow_vouchers_garage v
LEFT JOIN cases_garage c ON c.id = v.case_id
WHERE v.voucher_code = ANY($1::text[])`;

const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 2 });

async function main(): Promise<void> {
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));

  // Nạp sau khi env đã được resolve để DataSource đọc đúng DATABASE_URL.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const ds: DataSource = require('../../../../db/data-source').default;
  /* eslint-enable @typescript-eslint/no-require-imports */

  // Phần đọc (dry-run) chỉ dùng DataSource thuần; AppModule chỉ nạp khi thật sự --apply.
  await ds.initialize();
  let app: { get: (t: unknown) => unknown; close: () => Promise<void> } | null =
    null;
  try {
    const [{ current_database: db }] = await ds.query(
      'SELECT current_database()',
    );
    console.log(`[DB] current_database() = ${db}`);

    const codes = [
      ...new Set(
        DUPLICATE_RECEIPT_TARGETS.flatMap((t) =>
          t.keepVoucherCode
            ? [t.voucherCode, t.keepVoucherCode]
            : [t.voucherCode],
        ),
      ),
    ];
    const rows: VoucherRow[] = (
      (await ds.query(VOUCHER_SQL, [codes])) as Array<Record<string, unknown>>
    ).map((r) => ({
      id: String(r.id),
      voucherCode: String(r.voucher_code),
      voucherType: String(r.voucher_type),
      status: String(r.status),
      amount: Number(r.amount),
      isDeleted: Boolean(r.is_deleted),
      caseCode: r.case_code ? (r.case_code as string) : null,
      caseStatus: r.case_status ? (r.case_status as string) : null,
      cashflowManagementId: r.cashflow_management_id
        ? (r.cashflow_management_id as string)
        : null,
    }));

    const plan: CancelPlanItem[] = planDuplicateCancellations(
      DUPLICATE_RECEIPT_TARGETS,
      rows,
    );
    console.table(
      plan.map((p) => ({
        Phiếu: p.target.voucherCode,
        Loại: p.target.voucherType,
        'Phiếu dịch vụ': p.target.caseCode,
        'Số tiền': fmt(p.target.amount),
        'Trạng thái': p.voucher?.status ?? '-',
        'Phiếu giữ': p.target.keepVoucherCode ?? '-',
        'Hành động': p.action,
        'Ghi chú': p.reason ?? '',
      })),
    );
    const errors = plan.filter((p) => p.action === 'ERROR');
    const todo = plan.filter((p) => p.action === 'CANCEL');
    const sum = (type: string) =>
      todo
        .filter((p) => p.target.voucherType === type)
        .reduce((s, p) => s + p.target.amount, 0);
    console.log(
      `[PLAN] hủy ${todo.length} phiếu (thu ${fmt(sum('RECEIPT'))}, chi ${fmt(sum('PAYMENT'))}); ` +
        `đã hủy sẵn ${plan.filter((p) => p.action === 'SKIP_ALREADY').length}; lỗi ${errors.length}`,
    );
    if (errors.length) {
      console.error('[ABORT] Có dòng lỗi, không ghi gì.');
      process.exitCode = 1;
      return;
    }
    if (!guard.allowed) {
      console.log(`[DRY-RUN] ${guard.message}`);
      return;
    }
    if (!todo.length) {
      console.log('[DONE] Không có gì để hủy.');
      return;
    }

    const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const revertFile = join(dir, `revert-cancel-${stamp}.json`);
    writeFileSync(
      revertFile,
      JSON.stringify(
        {
          database: db,
          createdAt: new Date().toISOString(),
          vouchers: todo.map((p) => ({
            id: p.voucher!.id,
            voucherCode: p.voucher!.voucherCode,
            previousStatus: p.voucher!.status,
          })),
        },
        null,
        2,
      ),
    );
    console.log(`[REVERT] ${revertFile}`);

    /* eslint-disable @typescript-eslint/no-require-imports */
    const { NestFactory } = require('@nestjs/core');
    const { AppModule } = require('../../../../app.module');
    const {
      GarageDebtsFlowService,
    } = require('../services/garage-debts-flow.service');
    /* eslint-enable @typescript-eslint/no-require-imports */
    app = await NestFactory.createApplicationContext(AppModule, {
      logger: ['error', 'warn'],
    });
    const flow = app!.get(GarageDebtsFlowService) as {
      changeVoucherStatus: (
        branchId: string | undefined,
        id: string,
        next: string,
        meta: FlowCommandMeta,
      ) => Promise<unknown>;
    };
    for (const p of todo) {
      await flow.changeVoucherStatus(
        undefined,
        p.voucher!.id,
        'CANCELLED',
        internalFlowMeta(null),
      );
      console.log(`[OK] hủy ${p.voucher!.voucherCode}`);
    }

    const after = (await ds.query(VOUCHER_SQL, [
      todo.map((p) => p.target.voucherCode),
    ])) as Array<Record<string, unknown>>;
    const bad = after.filter((r) => r.status !== 'CANCELLED');
    console.log(
      bad.length
        ? `[FAILED] ${bad.length} phiếu chưa CANCELLED`
        : `[DONE] ${after.length} phiếu đã CANCELLED`,
    );
    if (bad.length) process.exitCode = 1;
  } finally {
    if (app) await app.close();
    if (ds.isInitialized) await ds.destroy();
  }
}

main().catch((err) => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
