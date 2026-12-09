/**
 * Gỡ chiết khấu bị ghi thành phiếu thu (hủy hoặc giảm phiếu LEGACY) và gắn lại sao kê GR-PDV2607-0014,
 * rồi dựng lại phân bổ bằng `LegacyAllocationSyncService.syncCase` (không qua `updateVoucher`).
 *
 * Dry-run (mặc định) chạy trọn trong một transaction rồi ROLLBACK. Ghi thật: `--apply --confirm=<tên DB>`.
 * Giá trị cũ ghi ở `backups/garage-debts-cleanup/revert-discount-<giờ>.json`.
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-discount-receipts.ts .env.greenway-production
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { DataSource, EntityManager } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import {
  DISCOUNT_RECEIPT_TARGETS,
  planDiscountReceipt,
} from '../helpers/garage-discount-receipts.plan';

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) throw new Error('Chỉ định file env tường minh');
Object.assign(process.env, scriptEnv.config);

/** Phiếu thu bảo hiểm 0014 đang gắn đầu nhận của lệnh chuyển vốn nội bộ. */
const RELINK = {
  caseCode: 'GR-PDV2607-0014',
  voucherCode: 'MIG-20260728-5CC577',
  invoiceNo: '1215',
  amount: 2660850,
  fromRef: '0831ZLPm-8AvwlcDJl',
  toRef: 'FT26204A02003348',
};

type Row = Record<string, any>;

const snapshot = async (m: EntityManager, caseId: string): Promise<Row> => {
  const [r] = await m.query(
    `SELECT k.tien_co_thue::float AS net,
       (SELECT COALESCE(SUM(amount),0)::float FROM kgara_case_settlements s WHERE s.case_id = k.id AND s.settlement_type = 'RECEIPT') AS thu,
       (SELECT COALESCE(SUM(balance_amount),0)::float FROM debts_garage d WHERE d.case_id = k.id AND d.direction = 'RECEIVABLE' AND NOT d.is_deleted AND d.status <> 'VOID') AS no,
       (SELECT string_agg(d.party_type || ' thu ' || d.settled_amount::float || '/' || d.original_amount::float, '; ' ORDER BY d.party_type)
          FROM debts_garage d WHERE d.case_id = k.id AND d.direction = 'RECEIVABLE' AND NOT d.is_deleted AND d.status <> 'VOID') AS dong,
       (SELECT string_agg(d.settled_amount::float || '/' || d.original_amount::float, '; ')
          FROM debts_garage d WHERE d.case_id = k.id AND d.direction = 'PAYABLE' AND NOT d.is_deleted AND d.status <> 'VOID') AS chi
     FROM kgara_cases k WHERE k.id = $1`,
    [caseId],
  );
  return r;
};

async function main(): Promise<void> {
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require('../../../../app.module');
  const {
    LegacyAllocationSyncService,
  } = require('../legacy/legacy-allocation-sync.service');
  const { DataSource } = require('typeorm');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  const ds: DataSource = app.get(DataSource);
  const sync = app.get(LegacyAllocationSyncService, { strict: false });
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
    const caseIds = new Map<string, string>();
    const before = new Map<string, Row>();

    const touch = async (caseCode: string, caseId: string) => {
      caseIds.set(caseCode, caseId);
      if (!before.has(caseCode))
        before.set(caseCode, await snapshot(m, caseId));
    };

    for (const target of DISCOUNT_RECEIPT_TARGETS) {
      const [v] = await m.query(
        `SELECT v.id, v.case_id, k.so_chung_tu AS case_code, v.source, v.status, v.amount::float AS amount,
           v.erp_bank_transaction_id AS bank,
           (SELECT COUNT(*)::int FROM kgara_case_settlements s WHERE s.cashflow_voucher_id = v.id) AS st_count,
           (SELECT COALESCE(SUM(s.amount),0)::float FROM kgara_case_settlements s WHERE s.cashflow_voucher_id = v.id) AS st_amount,
           (SELECT COUNT(*)::int FROM debt_allocations_garage a WHERE a.voucher_id = v.id AND a.origin <> 'LEGACY' AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL) AS native
         FROM cashflow_vouchers_garage v JOIN kgara_cases k ON k.id = v.case_id
         WHERE v.voucher_code = $1 AND v.is_deleted = false FOR UPDATE OF v`,
        [target.voucherCode],
      );
      const plan = planDiscountReceipt(
        target,
        v
          ? {
              caseCode: v.case_code,
              source: v.source,
              status: v.status,
              amount: v.amount,
              bankTxnId: v.bank,
              settlementCount: v.st_count,
              settlementAmount: v.st_amount,
              nativeAllocations: v.native,
            }
          : null,
      );
      console.log(
        `${target.caseCode} ${target.voucherCode}: ${target.fromAmount} → ${target.toAmount} [${plan.action}]`,
      );
      if (plan.action === 'ERROR')
        throw new Error(`${target.voucherCode}: ${plan.reason}`);
      if (plan.action === 'SKIP') continue;
      await touch(target.caseCode, v.case_id);
      const settlements = await m.query(
        'SELECT * FROM kgara_case_settlements WHERE cashflow_voucher_id = $1',
        [v.id],
      );
      revert.push({
        voucherId: v.id,
        voucherCode: target.voucherCode,
        amount: v.amount,
        status: v.status,
        settlements,
      });
      if (plan.action === 'CANCEL') {
        await m.query(
          `UPDATE cashflow_vouchers_garage SET status = 'CANCELLED', updated_at = now() WHERE id = $1`,
          [v.id],
        );
        await m.query(
          `UPDATE kgara_cashflow_vouchers SET payment_status = 'CANCELLED', updated_at = now() WHERE id = $1`,
          [v.id],
        );
        await m.query(
          'DELETE FROM kgara_case_settlements WHERE cashflow_voucher_id = $1',
          [v.id],
        );
      } else {
        for (const sql of [
          'UPDATE cashflow_vouchers_garage SET amount = $2, updated_at = now() WHERE id = $1',
          'UPDATE kgara_cashflow_vouchers SET amount = $2, updated_at = now() WHERE id = $1',
          'UPDATE kgara_case_settlements SET amount = $2, updated_at = now() WHERE cashflow_voucher_id = $1',
        ])
          await m.query(sql, [v.id, target.toAmount]);
      }
    }

    // Gắn lại sao kê 0014.
    const [r] = await m.query(
      `SELECT v.id, v.case_id, v.trans_date, old.id AS old_id, nw.id AS new_id, nw.trans_date AS new_date,
         nw.credit_amount::float AS new_credit, v.erp_bank_transaction_id AS cur,
         (SELECT COUNT(*)::int FROM erp_invoice_voucher_netoff n WHERE n.bank_transaction_id = nw.id)
         + (SELECT COUNT(*)::int FROM kgara_case_settlements s WHERE s.bank_transaction_id = nw.id) AS new_used,
         n.id AS netoff_id, n.net_off_amount::float AS netoff_amount
       FROM cashflow_vouchers_garage v
       JOIN erp_bank_transactions old ON old.reference_number = $2 AND NOT old.is_deleted
       JOIN erp_bank_transactions nw ON nw.reference_number = $3 AND NOT nw.is_deleted
       LEFT JOIN erp_invoices i ON i.invoice_no = $4 AND i.settlement_order = $5 AND NOT i.is_deleted
       LEFT JOIN erp_invoice_voucher_netoff n ON n.invoice_id = i.id AND n.bank_transaction_id = old.id
       WHERE v.voucher_code = $1 AND v.is_deleted = false`,
      [
        RELINK.voucherCode,
        RELINK.fromRef,
        RELINK.toRef,
        RELINK.invoiceNo,
        RELINK.caseCode,
      ],
    );
    if (!r) throw new Error('Không thấy phiếu hoặc sao kê của 0014');
    if (r.cur === r.new_id) console.log(`${RELINK.voucherCode}: [SKIP]`);
    else {
      if (
        r.cur !== r.old_id ||
        r.new_used !== 0 ||
        r.new_credit !== RELINK.amount ||
        r.netoff_amount !== RELINK.amount
      )
        throw new Error('Dữ liệu sao kê 0014 khác mong đợi');
      await touch(RELINK.caseCode, r.case_id);
      const settlements = await m.query(
        'SELECT * FROM kgara_case_settlements WHERE cashflow_voucher_id = $1',
        [r.id],
      );
      revert.push({
        voucherId: r.id,
        voucherCode: RELINK.voucherCode,
        bankTxnId: r.old_id,
        transDate: r.trans_date,
        netoffId: r.netoff_id,
        settlements,
      });
      for (const sql of [
        'UPDATE cashflow_vouchers_garage SET erp_bank_transaction_id = $2, trans_date = $3, updated_at = now() WHERE id = $1',
        'UPDATE kgara_cashflow_vouchers SET erp_bank_transaction_id = $2, trans_date = $3, updated_at = now() WHERE id = $1',
        'UPDATE kgara_case_settlements SET bank_transaction_id = $2, trans_date = $3, updated_at = now() WHERE cashflow_voucher_id = $1',
      ])
        await m.query(sql, [r.id, r.new_id, r.new_date]);
      await m.query(
        'UPDATE erp_invoice_voucher_netoff SET bank_transaction_id = $2, updated_at = now() WHERE id = $1',
        [r.netoff_id, r.new_id],
      );
      console.log(
        `${RELINK.voucherCode} + HĐ ${RELINK.invoiceNo}: ${RELINK.fromRef} → ${RELINK.toRef}`,
      );
    }

    const table: Row[] = [];
    for (const [caseCode, caseId] of caseIds) {
      await m.query(
        `UPDATE kgara_cases k SET tien_da_thanh_toan = x.thu,
           tien_con_phai_thanh_toan = GREATEST(k.tien_co_thue - x.thu, 0), updated_at = now()
         FROM (SELECT COALESCE(SUM(amount),0) AS thu FROM kgara_case_settlements WHERE case_id = $1 AND settlement_type = 'RECEIPT') x
         WHERE k.id = $1`,
        [caseId],
      );
      await sync.syncCase(m, caseId);
      const b = before.get(caseCode)!;
      const a = await snapshot(m, caseId);
      table.push({
        phiếu: caseCode,
        'phải thu': a.net,
        'thu trước': b.thu,
        'thu sau': a.thu,
        'nợ trước': b.no,
        'nợ sau': a.no,
        'dòng sổ nợ sau': a.dong,
        'đã chi/phải trả trước': b.chi,
        'đã chi/phải trả sau': a.chi,
      });
      if (a.thu !== a.net || a.no !== 0)
        throw new Error(`${caseCode}: sau sửa thu ${a.thu}, nợ ${a.no}`);
    }
    console.table(table);

    if (!guard.allowed) {
      await qr.rollbackTransaction();
      console.log(`[DRY-RUN] đã ROLLBACK. ${guard.message}`);
      return;
    }
    const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `revert-discount-${Date.now()}.json`);
    writeFileSync(file, JSON.stringify(revert, null, 2));
    await qr.commitTransaction();
    console.log(`[COMMIT] revert: ${file}`);

    // Cập nhật số đã thu / còn nợ của phiếu V2 sau khi đã commit.
    const projector = app.get('GARAGE_CASE_PROJECTOR', { strict: false });
    for (const caseId of caseIds.values()) await projector.projectCase(caseId);
    console.table(
      await ds.query(
        `SELECT case_code, total_amount_with_tax::float AS tong, paid_amount::float AS thu, outstanding_amount::float AS no
         FROM cases_garage WHERE id = ANY($1::uuid[]) ORDER BY 1`,
        [[...caseIds.values()]],
      ),
    );
  } catch (e) {
    if (qr.isTransactionActive) await qr.rollbackTransaction();
    throw e;
  } finally {
    await qr.release();
    await app.close();
  }
}

main().catch((err) => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
