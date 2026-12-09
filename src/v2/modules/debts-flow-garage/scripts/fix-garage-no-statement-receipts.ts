/**
 * Plan A (KINDU-3911): dọn phiếu thu không sao kê trên phiếu dịch vụ đã xuất HĐ và gỡ sao kê vay vốn.
 *  1. `LOAN_UNLINK_TARGETS`: gỡ cấn trừ HĐ, bỏ settlement, hủy phiếu thu đang gắn dòng sao kê của người cho vay.
 *  2. `CANCEL_RECEIPT_TARGETS`: hủy phiếu thu `PAID` không có sao kê (không tạo dự thu).
 *  Sau đó dựng lại phân bổ bằng `LegacyAllocationSyncService.syncCase` (không qua `updateVoucher`).
 *  Gắn sao kê cho phiếu khớp được chạy riêng: `link-garage-receipts-to-bank-and-invoices.ts --set=t12` (chạy trước).
 *
 * Dry-run (mặc định) chạy trọn trong một transaction rồi ROLLBACK. Ghi thật: `--apply --confirm=<tên DB>`.
 * Giá trị cũ ghi ở `backups/garage-debts-cleanup/revert-nostatement-<giờ>.json`.
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-no-statement-receipts.ts .env.greenway-production
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { DataSource, EntityManager } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import { isBankLoanCounterparty } from '../../../../common/utils/bank-loan-counterparty';
import {
  planCancelReceipt,
  planLoanUnlink,
  type ReceiptState,
} from '../helpers/garage-no-statement-receipts.plan';
import {
  CANCEL_RECEIPT_TARGETS,
  LOAN_UNLINK_TARGETS,
} from '../helpers/garage-no-statement-receipts.targets';

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) throw new Error('Chỉ định file env tường minh');
Object.assign(process.env, scriptEnv.config);

type Row = Record<string, any>;

const snapshot = async (m: EntityManager, caseId: string): Promise<Row> => {
  const [r] = await m.query(
    `SELECT k.tien_co_thue::float AS net,
       (SELECT COALESCE(SUM(amount),0)::float FROM kgara_case_settlements s WHERE s.case_id = k.id AND s.settlement_type = 'RECEIPT') AS thu,
       (SELECT COALESCE(SUM(balance_amount),0)::float FROM debts_garage d WHERE d.case_id = k.id AND d.direction = 'RECEIVABLE' AND NOT d.is_deleted AND d.status <> 'VOID') AS no,
       (SELECT COALESCE(SUM(balance_amount),0)::float FROM debts_garage d WHERE d.case_id = k.id AND d.direction = 'PAYABLE' AND NOT d.is_deleted AND d.status <> 'VOID') AS tra,
       (SELECT string_agg(d.party_type || ' thu ' || d.settled_amount::float || '/' || d.original_amount::float, '; ' ORDER BY d.party_type)
          FROM debts_garage d WHERE d.case_id = k.id AND d.direction = 'RECEIVABLE' AND NOT d.is_deleted AND d.status <> 'VOID') AS dong
     FROM kgara_cases k WHERE k.id = $1`,
    [caseId],
  );
  return r;
};

/** Phiếu + trạng thái sao kê/phân bổ, khóa dòng để sửa. */
const loadVoucher = async (
  m: EntityManager,
  code: string,
): Promise<{ row: Row; state: ReceiptState } | null> => {
  const [v] = await m.query(
    `SELECT v.id, v.case_id, k.so_chung_tu AS case_code, v.voucher_type, v.status, v.amount::float AS amount,
       v.erp_bank_transaction_id AS bank, v.trans_date,
       (v.erp_bank_transaction_id IS NOT NULL
         OR EXISTS (SELECT 1 FROM kgara_case_settlements s WHERE s.cashflow_voucher_id = v.id AND s.bank_transaction_id IS NOT NULL)) AS has_bank,
       (SELECT COUNT(*)::int FROM debt_allocations_garage a WHERE a.voucher_id = v.id AND a.origin <> 'LEGACY' AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL) AS native
     FROM cashflow_vouchers_garage v JOIN kgara_cases k ON k.id = v.case_id
     WHERE v.voucher_code = $1 AND v.is_deleted = false FOR UPDATE OF v`,
    [code],
  );
  if (!v) return null;
  return {
    row: v,
    state: {
      caseCode: v.case_code,
      voucherType: v.voucher_type,
      status: v.status,
      amount: v.amount,
      hasBankStatement: v.has_bank,
      nativeAllocations: v.native,
    },
  };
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
    const plan: Row[] = [];

    const touch = async (caseCode: string, caseId: string) => {
      caseIds.set(caseCode, caseId);
      if (!before.has(caseCode))
        before.set(caseCode, await snapshot(m, caseId));
    };
    const cancelVoucher = async (row: Row, clearBank: boolean) => {
      const settlements = await m.query(
        'SELECT * FROM kgara_case_settlements WHERE cashflow_voucher_id = $1',
        [row.id],
      );
      await m.query(
        `UPDATE cashflow_vouchers_garage SET status = 'CANCELLED',
           erp_bank_transaction_id = CASE WHEN $2 THEN NULL ELSE erp_bank_transaction_id END, updated_at = now() WHERE id = $1`,
        [row.id, clearBank],
      );
      await m.query(
        `UPDATE kgara_cashflow_vouchers SET payment_status = 'CANCELLED',
           erp_bank_transaction_id = CASE WHEN $2 THEN NULL ELSE erp_bank_transaction_id END, updated_at = now() WHERE id = $1`,
        [row.id, clearBank],
      );
      await m.query(
        'DELETE FROM kgara_case_settlements WHERE cashflow_voucher_id = $1',
        [row.id],
      );
      return settlements;
    };

    // 1. Gỡ sao kê vay vốn.
    for (const t of LOAN_UNLINK_TARGETS) {
      const v = await loadVoucher(m, t.voucherCode);
      const netoff: Row[] = await m.query(
        `SELECT n.* FROM erp_invoice_voucher_netoff n
           JOIN erp_bank_transactions b ON b.id = n.bank_transaction_id
          WHERE b.reference_number = $1`,
        [t.bankRef],
      );
      const [bank] = await m.query(
        `SELECT description, correspondent_name, correspondent_account FROM erp_bank_transactions
          WHERE reference_number = $1 AND is_deleted = false`,
        [t.bankRef],
      );
      if (
        !bank ||
        !isBankLoanCounterparty({
          description: bank.description,
          correspondentName: bank.correspondent_name,
          correspondentAccount: bank.correspondent_account,
        })
      )
        throw new Error(`${t.bankRef}: không phải sao kê của người cho vay`);
      const p = planLoanUnlink(t, v?.state ?? null, netoff.length);
      console.log(
        `[VAY VỐN] ${t.caseCode} ${t.voucherCode} ${t.amount} (sao kê ${t.bankRef}, ${netoff.length} cấn trừ): ${p.action}`,
      );
      plan.push({
        loại: 'gỡ vay vốn',
        phiếu: t.caseCode,
        mã: t.voucherCode,
        số: t.amount,
        kết: p.action,
      });
      if (p.action === 'ERROR')
        throw new Error(`${t.voucherCode}: ${p.reason}`);
      if (p.action === 'SKIP') continue;
      await touch(t.caseCode, v!.row.case_id);
      const settlements = await cancelVoucher(v!.row, true);
      await m.query(
        `DELETE FROM erp_invoice_voucher_netoff WHERE id = ANY($1::uuid[])`,
        [netoff.map((n) => n.id)],
      );
      revert.push({
        kind: 'LOAN_UNLINK',
        voucherId: v!.row.id,
        voucherCode: t.voucherCode,
        status: v!.row.status,
        bankTxnId: v!.row.bank,
        transDate: v!.row.trans_date,
        settlements,
        netoff,
      });
    }

    // 2. Hủy phiếu thu không sao kê.
    for (const t of CANCEL_RECEIPT_TARGETS) {
      const v = await loadVoucher(m, t.voucherCode);
      const p = planCancelReceipt(t, v?.state ?? null);
      console.log(`${t.caseCode} ${t.voucherCode} ${t.amount}: ${p.action}`);
      plan.push({
        loại: t.voucherType === 'PAYMENT' ? 'hủy chi' : 'hủy thu',
        phiếu: t.caseCode,
        mã: t.voucherCode,
        số: t.amount,
        kết: p.action,
      });
      if (p.action === 'ERROR')
        throw new Error(`${t.voucherCode}: ${p.reason}`);
      if (p.action === 'SKIP') continue;
      await touch(t.caseCode, v!.row.case_id);
      const settlements = await cancelVoucher(v!.row, false);
      revert.push({
        kind: t.voucherType === 'PAYMENT' ? 'CANCEL_PAYMENT' : 'CANCEL_RECEIPT',
        voucherId: v!.row.id,
        voucherCode: t.voucherCode,
        status: v!.row.status,
        amount: v!.row.amount,
        settlements,
      });
    }

    // Kiểm: không còn netoff, settlement hay phiếu còn hiệu lực gắn dòng sao kê vay vốn.
    const bound: Row[] = await m.query(
      `SELECT b.reference_number AS ref, b.description, b.correspondent_name, b.correspondent_account
         FROM erp_bank_transactions b
        WHERE b.is_deleted = false
          AND (EXISTS (SELECT 1 FROM erp_invoice_voucher_netoff n WHERE n.bank_transaction_id = b.id)
            OR EXISTS (SELECT 1 FROM kgara_case_settlements s WHERE s.bank_transaction_id = b.id)
            OR EXISTS (SELECT 1 FROM cashflow_vouchers_garage v WHERE v.erp_bank_transaction_id = b.id AND v.is_deleted = false AND v.status <> 'CANCELLED'))`,
    );
    const stillLoan = bound.filter((b) =>
      isBankLoanCounterparty({
        description: b.description,
        correspondentName: b.correspondent_name,
        correspondentAccount: b.correspondent_account,
      }),
    );
    if (stillLoan.length)
      throw new Error(
        `Còn ${stillLoan.length} dòng vay vốn đang gắn: ${stillLoan.map((b) => b.ref).join(', ')}`,
      );
    console.log(
      '[KIỂM] không còn sao kê vay vốn nào đang gắn phiếu thu hoặc cấn trừ HĐ',
    );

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
        'thu trước': b.thu,
        'thu sau': a.thu,
        'nợ trước': b.no,
        'nợ sau': a.no,
        'phải trả trước': b.tra,
        'phải trả sau': a.tra,
        'dòng sổ nợ sau': a.dong,
      });
    }
    console.table(plan);
    console.table(table);
    console.log(
      `[TỔNG] ${revert.length} phiếu đổi, ${caseIds.size} phiếu dịch vụ`,
    );

    if (!guard.allowed) {
      await qr.rollbackTransaction();
      console.log(`[DRY-RUN] đã ROLLBACK. ${guard.message}`);
      return;
    }
    const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `revert-nostatement-${Date.now()}.json`);
    writeFileSync(file, JSON.stringify(revert, null, 2));
    await qr.commitTransaction();
    console.log(`[COMMIT] revert: ${file}`);

    // Cập nhật số đã thu / còn nợ của phiếu V2 sau khi đã commit.
    const projector = app.get('GARAGE_CASE_PROJECTOR', { strict: false });
    for (const caseId of caseIds.values()) await projector.projectCase(caseId);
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
