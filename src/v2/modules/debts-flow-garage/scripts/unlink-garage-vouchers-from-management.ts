/**
 * unlink-garage-vouchers-from-management.ts (KINDU-4109)
 *
 * Gỡ liên kết dòng tiền/sao kê của phiếu thu chi garage gắn nhầm, trong danh sách đã duyệt
 * (`helpers/garage-unlink-management.targets.ts`), qua `GarageVoucherManagementLinkService.unlink`
 * (xóa `cashflow_management_id`, `erp_bank_transaction_id`, `erp_cash_voucher_id`, mirror sang
 * `kgara_cashflow_vouchers` và settlement). Phiếu giữ nguyên trạng thái và số tiền.
 *
 * Mặc định DRY-RUN (chỉ đọc). `--apply` mới ghi; DB production cần thêm `--confirm=<tên DB>`.
 * Env tường minh (`load-script-env.ts`), ví dụ:
 *   bunx ts-node -r tsconfig-paths/register src/v2/modules/debts-flow-garage/scripts/unlink-garage-vouchers-from-management.ts \
 *     --target=greenway-production [--apply --confirm=erp_greenway_production]
 *
 * Trước khi ghi, ghi file revert `backups/garage-debts-cleanup/revert-unlink-<giờ>.json` (id phiếu, dòng đã gắn).
 * Khôi phục: `GarageVoucherManagementLinkService.link(undefined, id, managementId, null)`; riêng phiếu chi gắn
 * dòng tiền về thì `link` sẽ từ chối (chỉ gắn đúng loại), khi đó khôi phục bằng SQL từ file revert.
 */
import { mkdirSync, writeFileSync } from 'fs';
import type { DataSource } from 'typeorm';
import { join } from 'path';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import {
  planUnlinks,
  type UnlinkPlanItem,
  type UnlinkVoucherRow,
} from '../helpers/garage-unlink-management.plan';
import { UNLINK_MANAGEMENT_TARGETS } from '../helpers/garage-unlink-management.targets';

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
       v.amount::numeric AS amount, v.is_deleted, c.case_code,
       v.erp_bank_transaction_id::text AS erp_bank_transaction_id,
       v.cashflow_management_id::text AS cashflow_management_id
FROM cashflow_vouchers_garage v
LEFT JOIN cases_garage c ON c.id = v.case_id
WHERE v.voucher_code = ANY($1::text[])`;

const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 2 });

async function loadRows(
  ds: DataSource,
  codes: string[],
): Promise<UnlinkVoucherRow[]> {
  return (
    (await ds.query(VOUCHER_SQL, [codes])) as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    voucherCode: String(r.voucher_code),
    voucherType: String(r.voucher_type),
    status: String(r.status),
    amount: Number(r.amount),
    isDeleted: Boolean(r.is_deleted),
    caseCode: r.case_code ? (r.case_code as string) : null,
    erpBankTransactionId: r.erp_bank_transaction_id
      ? (r.erp_bank_transaction_id as string)
      : null,
    cashflowManagementId: r.cashflow_management_id
      ? (r.cashflow_management_id as string)
      : null,
  }));
}

async function main(): Promise<void> {
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));

  // Nạp sau khi env đã được resolve để DataSource đọc đúng DATABASE_URL.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const ds: DataSource = require('../../../../db/data-source').default;
  /* eslint-enable @typescript-eslint/no-require-imports */

  await ds.initialize();
  let app: { get: (t: unknown) => unknown; close: () => Promise<void> } | null =
    null;
  try {
    const [{ current_database: db }] = await ds.query(
      'SELECT current_database()',
    );
    console.log(`[DB] current_database() = ${db}`);

    const codes = UNLINK_MANAGEMENT_TARGETS.map((t) => t.voucherCode);
    const plan: UnlinkPlanItem[] = planUnlinks(
      UNLINK_MANAGEMENT_TARGETS,
      await loadRows(ds, codes),
    );
    console.table(
      plan.map((p) => ({
        Phiếu: p.target.voucherCode,
        Loại: p.target.voucherType,
        'Phiếu dịch vụ': p.target.caseCode,
        'Số tiền': fmt(p.target.amount),
        'Trạng thái': p.voucher?.status ?? '-',
        'Đang gắn':
          p.voucher?.cashflowManagementId ??
          p.voucher?.erpBankTransactionId ??
          '-',
        'Hành động': p.action,
        'Ghi chú': p.reason ?? '',
      })),
    );
    const errors = plan.filter((p) => p.action === 'ERROR');
    const todo = plan.filter((p) => p.action === 'UNLINK');
    console.log(
      `[PLAN] gỡ ${todo.length} phiếu; đã gỡ sẵn ${plan.filter((p) => p.action === 'SKIP_ALREADY').length}; lỗi ${errors.length}`,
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
      console.log('[DONE] Không có gì để gỡ.');
      return;
    }

    const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const revertFile = join(dir, `revert-unlink-${stamp}.json`);
    writeFileSync(
      revertFile,
      JSON.stringify(
        {
          database: db,
          createdAt: new Date().toISOString(),
          vouchers: todo.map((p) => ({
            id: p.voucher!.id,
            voucherCode: p.voucher!.voucherCode,
            cashflowManagementId: p.voucher!.cashflowManagementId,
            erpBankTransactionId: p.voucher!.erpBankTransactionId,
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
      GarageVoucherManagementLinkService,
    } = require('../services/garage-voucher-management-link.service');
    /* eslint-enable @typescript-eslint/no-require-imports */
    app = await NestFactory.createApplicationContext(AppModule, {
      logger: ['error', 'warn'],
    });
    const link = app!.get(GarageVoucherManagementLinkService) as {
      unlink: (
        branchId: string | undefined,
        voucherId: string,
        actorId: string | null,
      ) => Promise<unknown>;
    };
    for (const p of todo) {
      await link.unlink(undefined, p.voucher!.id, null);
      console.log(`[OK] gỡ liên kết ${p.voucher!.voucherCode}`);
    }

    const after = await loadRows(ds, codes);
    const bad = after.filter(
      (r) => r.cashflowManagementId || r.erpBankTransactionId,
    );
    console.log(
      bad.length
        ? `[FAILED] ${bad.length} phiếu vẫn còn liên kết`
        : `[DONE] ${after.length} phiếu đã gỡ liên kết`,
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
