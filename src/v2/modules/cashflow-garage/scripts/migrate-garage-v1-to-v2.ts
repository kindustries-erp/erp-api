/**
 * migrate-garage-v1-to-v2.ts (KINDU-4961)
 *
 * Migrate dữ liệu tiền garage từ V1 (`kgara_*`) sang V2, theo bước `--step=`:
 *   wipe     xóa cứng bảng tiền V2 garage (`migration/v1-migration.wipe.ts`, giữ file của phiếu có id V1).
 *   vouchers chép `kgara_cashflow_vouchers` (giữ id, mã; sao kê gắn thẳng), ghi danh bạ đối tượng.
 *   opex     chép chi phí V1 nhập tay (giữ id); chi phí từ phiếu chi do luồng V2 dựng lại.
 *   ledger   chép field ERP vụ việc từ `kgara_cases`, dựng nợ gốc, phân bổ, đã thu/còn thu mọi vụ việc.
 *   verify   đối chiếu số phiếu, tiền, đã trừ nợ từng vụ việc; CSV vào `backups/garage-migration/`.
 *   all      wipe → vouchers → opex → ledger → verify trong MỘT transaction.
 * Thiết kế: plan `.agents/plans/garage-v1-to-v2-migration`.
 *
 * Mặc định DRY-RUN: mọi lệnh chạy trong MỘT transaction rồi ROLLBACK, nên số liệu báo cáo khớp lần ghi thật.
 * Ghi khi có `--apply --confirm=<tên DB>` ở MỌI DB. Chạy `pg_dump` trước khi ghi. Env tường minh, ví dụ:
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/cashflow-garage/scripts/migrate-garage-v1-to-v2.ts --env=.env --step=all
 */
import type { DataSource, EntityManager } from 'typeorm';
import { resolveScriptEnv } from '../../../../common/scripts/load-script-env';
import {
  loadDefaults,
  stepLedger,
  stepOpex,
  stepVerify,
  stepVouchers,
  stepWipe,
} from '../migration/v1-migration.steps';
import { wipeAllowed } from '../migration/v1-migration.wipe';
import { GarageAllocationSyncService } from '../services/garage-allocation-sync.service';
import { GarageDebtLedgerProjector } from '../services/garage-debt-ledger.projector';
import { GarageDebtOriginService } from '../services/garage-debt-origin.service';
import { GarageDebtSettlementService } from '../services/garage-debt-settlement.service';
import { GarageVoucherAllocationService } from '../services/garage-voucher-allocation.service';
import { GarageVoucherCaseSplitService } from '../services/garage-voucher-case-split.service';

const argv = process.argv.slice(2);
const argValue = (name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const STEPS = ['wipe', 'vouchers', 'opex', 'ledger', 'verify', 'all'] as const;
type Step = (typeof STEPS)[number];
const REPORT_DIR = 'backups/garage-migration';

function buildSync(): GarageAllocationSyncService {
  const ledger = new GarageDebtLedgerProjector(new GarageDebtOriginService());
  const settlement = new GarageDebtSettlementService();
  return new GarageAllocationSyncService(
    ledger,
    settlement,
    new GarageVoucherAllocationService(
      settlement,
      ledger,
      new GarageVoucherCaseSplitService(),
    ),
  );
}

async function runSteps(
  m: EntityManager,
  step: Step,
  tag: string,
): Promise<void> {
  const want = (s: Step) => step === s || step === 'all';
  const defaults = await loadDefaults(m);
  console.log(
    `Chi nhánh mặc định: ${defaults.branchId ?? '(không có)'} / KGara ${defaults.branchExternalId ?? '(không có)'}\n`,
  );
  if (want('wipe')) await stepWipe(m);
  if (want('vouchers')) await stepVouchers(m, defaults);
  if (want('opex')) await stepOpex(m, defaults);
  if (want('ledger')) await stepLedger(m, buildSync());
  if (want('verify')) {
    const issues = await stepVerify(m, REPORT_DIR, tag);
    console.log(`verify: ${issues} chỗ lệch (xem nguyên nhân trong CSV).`);
  }
}

async function main(): Promise<void> {
  const step = argValue('step') as Step | undefined;
  if (!step || !STEPS.includes(step)) {
    throw new Error(`Thiếu hoặc sai --step= (${STEPS.join(' | ')}).`);
  }

  const scriptEnv = resolveScriptEnv({ argv });
  if (!scriptEnv.explicit) {
    throw new Error(
      'Chỉ định file env tường minh: .env.<tenant>-<stage> | --env=<file> | --target=<tenant>-<stage>',
    );
  }
  console.log(`ENV : ${scriptEnv.envSource}`);
  console.log(
    `DB  : ${scriptEnv.dbLabel}${scriptEnv.isProduction ? ' [PRODUCTION]' : ''}`,
  );

  // Nạp sau khi env đã được resolve, để DataSource đọc đúng DATABASE_URL.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  const qr = ds.createQueryRunner();
  await qr.connect();
  // REPEATABLE READ: mọi bước đọc V1 cùng một ảnh chụp, phiếu người dùng nhập giữa chừng không làm lệch verify.
  await qr.startTransaction('REPEATABLE READ');
  try {
    const [{ db }] = (await qr.manager.query(
      'SELECT current_database() AS db',
    )) as Array<{ db: string }>;
    const allowed = wipeAllowed(argv, db) && db === scriptEnv.dbName;
    console.log(`current_database() = ${db}`);
    console.log(
      `MODE: ${allowed ? 'APPLY (sẽ COMMIT)' : `DRY-RUN (ROLLBACK; ghi cần --apply --confirm=${db})`}\n`,
    );

    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
    await runSteps(
      qr.manager,
      step,
      `${db}-${step}-${stamp}-${allowed ? 'apply' : 'dry'}`,
    );

    if (allowed) {
      await qr.commitTransaction();
      console.log('\nĐÃ COMMIT.');
    } else {
      await qr.rollbackTransaction();
      console.log('\nDRY-RUN: đã ROLLBACK, DB không đổi.');
    }
  } catch (err) {
    await qr.rollbackTransaction();
    throw err;
  } finally {
    await qr.release();
    await ds.destroy();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
