/**
 * Cấn trừ đợt 2 (anh duyệt 10/12/2026): sao kê ĐẶNG BÁ THÀNH 8.418.800 (08/06, xe 51K51869) trả phần bảo hiểm
 * của 3 phiếu GR-PDV2604-0026-Copy1/2/3 (HĐ 943, 946, 947 đã cấn trừ sao kê). Mỗi phiếu có sẵn một dự thu tự sinh
 * `EXPECTED` ghi sai số tiền và bên KH. Script chuyển dự thu đó thành phiếu thu `PAID` bên BH theo đúng số tiền HĐ,
 * gắn sao kê (V2, V1) và tạo settlement V1 (cùng cách các phiếu cấn trừ cũ), rồi dựng lại phân bổ bằng
 * `LegacyAllocationSyncService.syncCase`. Mẫu: `rescale-garage-auto-receipt.ts`.
 *
 * Dry-run (mặc định) chạy trong transaction rồi ROLLBACK. Ghi thật: `--apply --confirm=<tên DB>`.
 * Revert (giá trị cũ của phiếu V2, V1 và id settlement đã tạo): `backups/garage-debts-cleanup/revert-copy-0026-<giờ>.json`.
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/link-garage-copy-0026-receipts.ts .env.greenway-production
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { DataSource, EntityManager } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';

const BANK_REF = '8681cN0C-89ikJDKZr';
const BANK_ROW_AMOUNT = 8_418_800;

interface Item {
  caseCode: string;
  voucherCode: string;
  fromAmount: number;
  toAmount: number;
  invoiceNo: string;
}

const ITEMS: Item[] = [
  {
    caseCode: 'GR-PDV2604-0026-Copy1',
    voucherCode: 'DT-GARA-261103-131824',
    fromAmount: 2_376_000,
    toAmount: 1_500_800,
    invoiceNo: '943',
  },
  {
    caseCode: 'GR-PDV2604-0026-Copy2',
    voucherCode: 'DT-GARA-261103-066674',
    fromAmount: 2_376_000,
    toAmount: 1_313_200,
    invoiceNo: '946',
  },
  {
    caseCode: 'GR-PDV2604-0026-Copy3',
    voucherCode: 'DT-GARA-261103-001137',
    fromAmount: 7_506_000,
    toAmount: 5_604_800,
    invoiceNo: '947',
  },
];

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) throw new Error('Chỉ định file env tường minh');
type Row = Record<string, any>;

const caseOf = async (m: EntityManager, caseCode: string): Promise<Row[]> =>
  (await m.query(
    `SELECT total_amount_with_tax::numeric AS "tổng", paid_amount::numeric AS "đã thu",
            outstanding_amount::numeric AS "còn thu", customer_receivable_amount::numeric AS "KH", insurer_receivable_amount::numeric AS "BH"
     FROM cases_garage WHERE case_code = $1`,
    [caseCode],
  )) as Row[];

const debtsOf = async (m: EntityManager, caseCode: string): Promise<Row[]> =>
  (await m.query(
    `SELECT d.party_type AS "bên", d.status AS "trạng thái", d.original_amount::numeric AS "gốc",
            d.balance_amount::numeric AS "còn nợ"
     FROM debts_garage d JOIN cases_garage c ON c.id = d.case_id
     WHERE c.case_code = $1 AND d.is_deleted = false AND d.direction = 'RECEIVABLE' ORDER BY 1`,
    [caseCode],
  )) as Row[];

async function main(): Promise<void> {
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  let app: {
    get: (t: unknown, o?: unknown) => unknown;
    close: () => Promise<void>;
  } | null = null;
  try {
    const [{ current_database: db }] = await ds.query(
      'SELECT current_database()',
    );
    console.log(`[DB] current_database() = ${db}`);

    const [bank] = (await ds.query(
      `SELECT id::text AS id, credit_amount::numeric AS credit, trans_date::date::text AS d, correspondent_name
       FROM erp_bank_transactions WHERE reference_number = $1 AND is_deleted = false`,
      [BANK_REF],
    )) as Row[];
    if (!bank || Number(bank.credit) !== BANK_ROW_AMOUNT)
      throw new Error('Sao kê không khớp số tiền');
    const [{ used }] = (await ds.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric AS used FROM cashflow_vouchers_garage
       WHERE erp_bank_transaction_id = $1::uuid AND is_deleted = false AND status <> 'CANCELLED'`,
      [bank.id],
    )) as Row[];
    if (Number(used) > 0) throw new Error('Sao kê đã gắn phiếu thu khác');

    const checks: Array<{ item: Item; voucherId: string; caseId: string }> = [];
    for (const item of ITEMS) {
      const [v] = (await ds.query(
        `SELECT v.id::text AS id, v.case_id::text AS case_id, v.amount::numeric AS amount, v.status, v.payer_type,
                v.is_auto_expected, v.erp_bank_transaction_id, c.case_code
         FROM cashflow_vouchers_garage v JOIN cases_garage c ON c.id = v.case_id
         WHERE v.voucher_code = $1 AND v.is_deleted = false`,
        [item.voucherCode],
      )) as Row[];
      const [inv] = (await ds.query(
        `SELECT COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n
                          WHERE n.invoice_id = i.id AND n.bank_transaction_id = $2::uuid), 0)::numeric AS off
         FROM erp_invoices i WHERE i.serial_no = 'C26TGA' AND i.invoice_no = $1 AND i.direction = 'OUT' AND i.is_deleted = false`,
        [item.invoiceNo, bank.id],
      )) as Row[];
      const errs: string[] = [];
      if (!v) errs.push('Không thấy phiếu');
      else {
        if (v.case_code !== item.caseCode) errs.push(`Thuộc ${v.case_code}`);
        if (v.status !== 'EXPECTED' || v.is_auto_expected !== true)
          errs.push(`Không còn là dự thu tự sinh (${v.status})`);
        if (Number(v.amount) !== item.fromAmount)
          errs.push(`Số tiền ${v.amount}, mong đợi ${item.fromAmount}`);
        if (v.erp_bank_transaction_id) errs.push('Đã gắn sao kê');
      }
      if (!inv || Number(inv.off) !== item.toAmount)
        errs.push(`HĐ ${item.invoiceNo} chưa cấn trừ đúng ${item.toAmount}`);
      if (errs.length) throw new Error(`${item.caseCode}: ${errs.join('; ')}`);
      checks.push({ item, voucherId: String(v.id), caseId: String(v.case_id) });
    }

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NestFactory } = require('@nestjs/core');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AppModule } = require('../../../../app.module');
    /* eslint-disable-next-line @typescript-eslint/no-require-imports */
    const legacySync = require('../legacy/legacy-allocation-sync.service');
    const { LegacyAllocationSyncService } = legacySync;
    app = await NestFactory.createApplicationContext(AppModule, {
      logger: ['error', 'warn'],
    });
    const sync = app!.get(LegacyAllocationSyncService, { strict: false }) as {
      syncCase: (m: EntityManager, caseId: string) => Promise<void>;
    };

    const qr = ds.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    const revert: Row[] = [];
    try {
      const m = qr.manager;
      for (const { item, voucherId, caseId } of checks) {
        console.log(
          `\n== ${item.caseCode} / ${item.voucherCode}: ${item.fromAmount} KH EXPECTED → ${item.toAmount} BH PAID`,
        );
        console.log('Trước:');
        console.table([
          ...(await caseOf(m, item.caseCode)),
          ...(await debtsOf(m, item.caseCode)),
        ]);
        const note = `10/12/2026: Cấn trừ đợt 2: HĐ ${item.invoiceNo} (C26TGA) ↔ sao kê ${BANK_REF} ${item.toAmount.toLocaleString('vi-VN')} (xe 51K51869, phần bảo hiểm của phiếu).`;
        const [old2] = (await m.query(
          `SELECT amount::numeric AS amount, payer_type, status, is_auto_expected, trans_date::text AS trans_date,
                  payment_method, note, erp_bank_transaction_id FROM cashflow_vouchers_garage WHERE id = $1::uuid`,
          [voucherId],
        )) as Row[];
        const [old1] = (await m.query(
          `SELECT amount::numeric AS amount, payment_status, is_auto_expected, trans_date::text AS trans_date,
                  payment_method, note, erp_bank_transaction_id FROM kgara_cashflow_vouchers WHERE id = $1::uuid`,
          [voucherId],
        )) as Row[];
        await m.query(
          `UPDATE cashflow_vouchers_garage SET amount = $2, payer_type = 'BH', erp_bank_transaction_id = $3::uuid,
                  status = 'PAID', is_auto_expected = false, trans_date = $4::date, payment_method = 'Chuyển khoản',
                  payment_content = 'Cấn trừ đợt 2', note = $5, updated_at = now() WHERE id = $1::uuid`,
          [voucherId, item.toAmount, bank.id, bank.d, note],
        );
        await m.query(
          `UPDATE kgara_cashflow_vouchers SET amount = $2, erp_bank_transaction_id = $3::uuid, payment_status = 'PAID',
                  is_auto_expected = false, trans_date = $4::date, payment_method = 'Chuyển khoản',
                  payment_content = 'Cấn trừ đợt 2', note = $5, updated_at = now() WHERE id = $1::uuid`,
          [voucherId, item.toAmount, bank.id, bank.d, note],
        );
        const [st] = (await m.query(
          `INSERT INTO kgara_case_settlements (case_id, bank_transaction_id, settlement_type, source_channel, category,
                  amount, trans_date, partner_name, note, payment_method, payer_type, cashflow_voucher_id)
           VALUES ($1::uuid, $2::uuid, 'RECEIPT', 'ON_SYSTEM', 'AUTO_NETOFF_INVOICE', $3, $4::date, $5, $6,
                   'BANK_TRANSFER', 'BH', $7::uuid) RETURNING id::text AS id`,
          [
            caseId,
            bank.id,
            item.toAmount,
            bank.d,
            bank.correspondent_name,
            note,
            voucherId,
          ],
        )) as Row[];
        revert.push({
          voucherId,
          voucherCode: item.voucherCode,
          caseId,
          v2: old2,
          v1: old1,
          settlementId: st.id,
        });
        await sync.syncCase(m, caseId);
        console.log('Sau:');
        console.table([
          ...(await caseOf(m, item.caseCode)),
          ...(await debtsOf(m, item.caseCode)),
        ]);
      }
      if (!guard.allowed) {
        await qr.rollbackTransaction();
        console.log(`[DRY-RUN] đã ROLLBACK. ${guard.message}`);
        return;
      }
      const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `revert-copy-0026-${Date.now()}.json`);
      writeFileSync(file, JSON.stringify({ db, revert }, null, 2));
      console.log(`[REVERT] ${file}`);
      await qr.commitTransaction();
      console.log('[APPLY] đã COMMIT.');
    } catch (e) {
      if (qr.isTransactionActive) await qr.rollbackTransaction();
      throw e;
    } finally {
      await qr.release();
    }
  } finally {
    if (app) await app.close();
    if (ds.isInitialized) await ds.destroy();
  }
}

main().catch((err) => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
