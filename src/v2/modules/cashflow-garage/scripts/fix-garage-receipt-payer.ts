/**
 * fix-garage-receipt-payer.ts (KINDU-3516, plan garage-debts-cleanup)
 * Sửa bên trả của phiếu thu garage ghi sai KH/BH, đi qua `GarageDebtsFlowService.updateVoucher`
 * (đảo và áp lại phân bổ nợ).
 * Mặc định DRY-RUN. `--apply --confirm=<tên DB>` mới ghi. Revert: `backups/garage-debts-cleanup/revert-payer-<giờ>.json`.
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register \
 *     src/v2/modul./scripts/fix-garage-receipt-payer.ts .env [--apply --confirm=erp_greenway_production]
 */
import { type FlowCommandMeta, internalFlowMeta } from '@/v2/core/flows/base';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { DataSource } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) throw new Error('Chỉ định file env tường minh');
Object.assign(process.env, scriptEnv.config);

interface Fix {
  voucherCode: string;
  caseCode: string;
  /** Giá trị mong đợi hiện tại (chặn chạy khi dữ liệu đã đổi). */
  currentPayer: 'KH' | 'BH';
  currentContent: string;
  payerType: 'KH' | 'BH';
  paymentContent: string;
}

/**
 * Nhóm có bằng chứng rõ (sao kê ghi bảo hiểm): đã được duyệt.
 * Đã bỏ PT-GARA-261020-381 (GR-PDV2610-0044): người chuyển là khách, chữ "xe bao hiem" trong nội dung
 * sao kê không có nghĩa bảo hiểm trả.
 */
const FIXES: Fix[] = [
  {
    voucherCode: 'PT-GARA-261124-558',
    caseCode: 'GR-PDV2610-0031',
    currentPayer: 'BH',
    currentContent: '1. KH thanh toán',
    payerType: 'BH',
    paymentContent: '3. BH thanh toán',
  },
  {
    // Dự thu BH đã chuyển PAID gắn sao kê Bảo Long (rà soát 0024/0026).
    voucherCode: 'DT-GARA-261019-544354',
    caseCode: 'GR-PDV2608-0024',
    currentPayer: 'KH',
    currentContent: '3. BH thanh toán',
    payerType: 'BH',
    paymentContent: '3. BH thanh toán',
  },
];

type Row = Record<string, unknown>;

async function main(): Promise<void> {
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  let app: { get: (t: unknown) => unknown; close: () => Promise<void> } | null =
    null;
  try {
    const [{ current_database: db }] = await ds.query(
      'SELECT current_database()',
    );
    console.log(`[DB] current_database() = ${db}`);
    const plan: Array<{ fix: Fix; id: string; todo: boolean; err?: string }> =
      [];
    for (const fix of FIXES) {
      const [v] = (await ds.query(
        `SELECT v.id::text AS id, v.payer_type, v.payment_content, v.status, c.case_code
         FROM cashflow_vouchers_garage v LEFT JOIN cases_garage c ON c.id = v.case_id
         WHERE v.voucher_code = $1 AND v.is_deleted = false`,
        [fix.voucherCode],
      )) as Row[];
      if (!v) {
        plan.push({ fix, id: '', todo: false, err: 'Không thấy phiếu' });
        continue;
      }
      const same =
        v.payer_type === fix.payerType &&
        v.payment_content === fix.paymentContent;
      const expected =
        v.payer_type === fix.currentPayer &&
        v.payment_content === fix.currentContent;
      const err =
        v.case_code !== fix.caseCode
          ? `Thuộc ${String(v.case_code)}`
          : v.status !== 'PAID'
            ? `Trạng thái ${String(v.status)}`
            : !same && !expected
              ? `Dữ liệu đã khác mong đợi (${String(v.payer_type)} / ${String(v.payment_content)})`
              : undefined;
      plan.push({ fix, id: String(v.id), todo: !same, err });
    }
    console.table(
      plan.map((p) => ({
        Phiếu: p.fix.voucherCode,
        'Phiếu dịch vụ': p.fix.caseCode,
        'Bên trả mới': p.fix.payerType,
        'Nội dung mới': p.fix.paymentContent,
        'Cần sửa': p.todo,
        Lỗi: p.err ?? '',
      })),
    );
    if (plan.some((p) => p.err)) {
      console.error('[ABORT] Có dòng lỗi');
      process.exitCode = 1;
      return;
    }
    if (!guard.allowed) {
      console.log(`[DRY-RUN] ${guard.message}`);
      return;
    }
    const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
    mkdirSync(dir, { recursive: true });
    const revertFile = join(
      dir,
      `revert-payer-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    );
    const revert = plan
      .filter((p) => p.todo)
      .map((p) => ({
        voucherId: p.id,
        voucherCode: p.fix.voucherCode,
        payerType: p.fix.currentPayer,
        paymentContent: p.fix.currentContent,
      }));
    writeFileSync(revertFile, JSON.stringify(revert, null, 2));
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
      updateVoucher: (
        b: undefined,
        id: string,
        dto: Row,
        meta: FlowCommandMeta,
      ) => Promise<unknown>;
    };
    for (const p of plan.filter((x) => x.todo)) {
      await flow.updateVoucher(
        undefined,
        p.id,
        { payerType: p.fix.payerType, paymentContent: p.fix.paymentContent },
        internalFlowMeta(null),
      );
      console.log(`[OK] ${p.fix.voucherCode}`);
    }
    console.log(`[REVERT] ${revertFile}`);
  } finally {
    if (app) await app.close();
    if (ds.isInitialized) await ds.destroy();
  }
}

main().catch((err) => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
