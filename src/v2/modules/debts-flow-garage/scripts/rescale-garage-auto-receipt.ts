/**
 * Thu nhỏ phiếu thu tự sinh (Auto Forecast) bị ghi PAID quá số tiền thật, gắn phần có sao kê, rồi dựng lại
 * phân bổ LEGACY của vụ việc từ settlement V1 (`LegacyAllocationSyncService.syncCase`).
 * Không dùng `updateVoucher` cho phiếu LEGACY (tính trùng nợ).
 *
 * Dry-run (mặc định) chạy toàn bộ trong một transaction rồi ROLLBACK để xem trước nợ sau khi sửa.
 * Ghi thật: `--apply --confirm=<tên DB>`. Ghi file revert vào `backups/garage-debts-cleanup/`.
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { DataSource, EntityManager } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';

interface Fix {
  voucherCode: string;
  caseCode: string;
  fromAmount: number;
  fromPayer: 'KH' | 'BH';
  toAmount: number;
  toPayer: 'KH' | 'BH';
  bankTxnId: string;
  bankRowAmount: number;
  /** false: phiếu LEGACY nhập tay (không phải Auto Forecast) có settlement V1. */
  requireAuto?: boolean;
}

/**
 * Đợt đã chạy: 0026 `DT-GARA-261019-497096` 6.984.400 KH → 4.987.520 BH (sao kê `a44ea921`, dòng 7.500.720).
 * Đợt hiện tại: 0049 và 0067.
 */
const FIXES: Fix[] = [
  {
    // 0049: phiếu tự sinh 3.402.000 = BH 2.862.000 (sao kê MIC) + KH 540.000 không có tiền thật.
    voucherCode: 'DT-GARA-260923-821555',
    caseCode: 'GR-PDV2609-0049',
    fromAmount: 3402000,
    fromPayer: 'KH',
    toAmount: 2862000,
    toPayer: 'BH',
    bankTxnId: 'ec479095-abb7-4c52-a687-de9b1d70ea56',
    bankRowAmount: 2862000,
  },
  {
    // 0067: phiếu nhập tay 2.948.000 ghi KH = BH 1.162.800 (sao kê DBV) + 1.785.200 thu thừa.
    voucherCode: 'PT-GARA-261031-679',
    caseCode: 'GR-PDV2607-0067',
    fromAmount: 2948000,
    fromPayer: 'KH',
    toAmount: 1162800,
    toPayer: 'BH',
    bankTxnId: '03fe271d-cb39-407c-a12b-ab98d0554231',
    bankRowAmount: 1162800,
    requireAuto: false,
  },
];

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
type Row = Record<string, unknown>;

async function debtsOf(m: EntityManager, caseCode: string): Promise<Row[]> {
  return (await m.query(
    `SELECT d.party_type AS "bên", d.status AS "trạng thái", d.original_amount::numeric AS "gốc",
            d.balance_amount::numeric AS "còn nợ"
     FROM debts_garage d JOIN cases_garage c ON c.id = d.case_id
     WHERE c.case_code = $1 AND d.is_deleted = false AND d.direction = 'RECEIVABLE' ORDER BY 1`,
    [caseCode],
  )) as Row[];
}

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

    const checks: Array<{ fix: Fix; voucherId: string; caseId: string }> = [];
    for (const fix of FIXES) {
      const [v] = (await ds.query(
        `SELECT v.id::text AS id, v.amount::numeric AS amount, v.payer_type, v.status, v.source, v.is_auto_expected,
                v.erp_bank_transaction_id::text AS bank, v.case_id::text AS case_id, c.case_code
         FROM cashflow_vouchers_garage v LEFT JOIN cases_garage c ON c.id = v.case_id
         WHERE v.voucher_code = $1 AND v.is_deleted = false`,
        [fix.voucherCode],
      )) as Row[];
      const errs: string[] = [];
      if (!v) errs.push('Không thấy phiếu');
      else {
        if (v.case_code !== fix.caseCode)
          errs.push(`Thuộc ${String(v.case_code)}`);
        if (v.status !== 'PAID') errs.push(`Trạng thái ${String(v.status)}`);
        if (
          v.source !== 'LEGACY' ||
          (fix.requireAuto !== false && v.is_auto_expected !== true)
        )
          errs.push('Không phải phiếu LEGACY tự sinh');
        if (Number(v.amount) !== fix.fromAmount)
          errs.push(`Số tiền ${String(v.amount)}, mong đợi ${fix.fromAmount}`);
        if (v.bank) errs.push('Đã gắn sao kê');
      }
      const [b] = (await ds.query(
        `SELECT credit_amount::numeric AS credit,
                (SELECT COALESCE(SUM(x.amount), 0) FROM cashflow_vouchers_garage x WHERE x.erp_bank_transaction_id = t.id AND x.is_deleted = false AND x.status <> 'CANCELLED') AS used_v2,
                (SELECT COUNT(*) FROM kgara_case_settlements s WHERE s.bank_transaction_id = t.id
                   AND NOT EXISTS (SELECT 1 FROM cashflow_vouchers_garage y WHERE y.id = s.cashflow_voucher_id)) AS st_orphan
         FROM erp_bank_transactions t WHERE t.id = $1::uuid`,
        [fix.bankTxnId],
      )) as Row[];
      if (!b || Number(b.credit) !== fix.bankRowAmount)
        errs.push('Sao kê không khớp số tiền');
      else if (
        Number(b.used_v2) + fix.toAmount > fix.bankRowAmount ||
        Number(b.st_orphan) > 0
      )
        errs.push('Sao kê đã dùng quá số tiền hoặc gắn settlement khác');
      if (errs.length) {
        console.error(`[ABORT] ${fix.voucherCode}: ${errs.join('; ')}`);
        process.exitCode = 1;
        return;
      }
      checks.push({ fix, voucherId: String(v.id), caseId: String(v.case_id) });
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

    const revert: Row[] = [];
    for (const { fix, voucherId, caseId } of checks) {
      console.log(
        `\n== ${fix.caseCode} / ${fix.voucherCode}: ${fix.fromAmount} → ${fix.toAmount} (${fix.toPayer}) + sao kê ${fix.bankTxnId.slice(0, 8)}`,
      );
      console.log('Trước:');
      console.table(await debtsOf(ds.manager, fix.caseCode));
      const dry = !guard.allowed;
      const qr = ds.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        const m = qr.manager;
        await m.query(
          `UPDATE cashflow_vouchers_garage SET amount = $2, payer_type = $3, erp_bank_transaction_id = $4::uuid, updated_at = now() WHERE id = $1::uuid`,
          [voucherId, fix.toAmount, fix.toPayer, fix.bankTxnId],
        );
        await m.query(
          `UPDATE kgara_cashflow_vouchers SET amount = $2, erp_bank_transaction_id = $3::uuid, updated_at = now() WHERE id = $1::uuid`,
          [voucherId, fix.toAmount, fix.bankTxnId],
        );
        const st = await m.query(
          `UPDATE kgara_case_settlements SET amount = $2, payer_type = $3, bank_transaction_id = $4::uuid, updated_at = now()
           WHERE cashflow_voucher_id = $1::uuid RETURNING id::text AS id`,
          [voucherId, fix.toAmount, fix.toPayer, fix.bankTxnId],
        );
        if ((st[0] as Row[]).length !== 1)
          throw new Error('Không thấy đúng 1 settlement V1 của phiếu');
        await sync.syncCase(m, caseId);
        console.log(dry ? 'Sau (xem trước, sẽ ROLLBACK):' : 'Sau:');
        console.table(await debtsOf(m, fix.caseCode));
        if (dry) await qr.rollbackTransaction();
        else {
          await qr.commitTransaction();
          revert.push({
            voucherId,
            voucherCode: fix.voucherCode,
            amount: fix.fromAmount,
            payerType: fix.fromPayer,
            bankTxnId: null,
            note: 'Revert: đặt lại amount/payer, bỏ sao kê ở v2, V1 voucher, settlement; chạy lại syncCase',
          });
        }
      } catch (e) {
        await qr.rollbackTransaction().catch(() => undefined);
        throw e;
      } finally {
        await qr.release();
      }
    }
    if (!guard.allowed) {
      console.log(`[DRY-RUN] ${guard.message}`);
      return;
    }
    const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
    mkdirSync(dir, { recursive: true });
    const file = join(
      dir,
      `revert-rescale-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    );
    writeFileSync(file, JSON.stringify(revert, null, 2));
    console.log(`[REVERT] ${file}`);
  } finally {
    if (app) await app.close();
    if (ds.isInitialized) await ds.destroy();
  }
}

main().catch((err) => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
