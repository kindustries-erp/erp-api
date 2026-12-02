/**
 * fix-garage-commission-migrate.ts — bước `migrate`: liệt kê và chạy migration đang chờ bằng runner của repo
 * (`ChronologicalMigrationExecutor`) trên ĐÚNG file env chỉ định (khác `bun run migration:run` đọc `.env` trần).
 * Mặc định chỉ liệt kê. Chạy: `--apply --confirm=<tên DB> --expect-pending=<n>`. Hoàn tác: `down()` của từng migration.
 *   TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/fix-garage-commission-migrate.ts .env.greenway-staging
 */
import type { DataSource } from 'typeorm';
import {
  resolveScriptEnv,
  ScriptEnvError,
} from '../../../../common/scripts/load-script-env';
import { ChronologicalMigrationExecutor } from '../../../../db/chronological-migration-executor';
import {
  assertExpectations,
  CommissionFixGuardError,
  resolveCommissionFixMode,
} from '../helpers/fix-garage-commission.guard';

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const scriptEnv = resolveScriptEnv({ argv });
  if (!scriptEnv.explicit) {
    throw new ScriptEnvError('Chỉ định file env tường minh.');
  }
  const mode = resolveCommissionFixMode(argv, scriptEnv.dbName);
  console.log(
    `BƯỚC: migrate\nDB  : ${scriptEnv.dbLabel}\nMODE: ${mode.message}`,
  );
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  try {
    const [{ db }] = (await ds.query('SELECT current_database() AS db')) as {
      db: string;
    }[];
    console.log(`📌 current_database() = ${db}\n`);
    if (db !== scriptEnv.dbName) {
      throw new CommissionFixGuardError(
        `DB thực tế ${db} khác env ${scriptEnv.dbName}.`,
      );
    }
    const executor = new ChronologicalMigrationExecutor(ds);
    const pending = await executor.getPendingMigrations();
    console.log(`Đang chờ: ${pending.length}`);
    pending.forEach((m) => console.log(`  [ ] ${m.name}`));
    console.log(`Cờ ghi: --expect-pending=${pending.length}`);
    if (!mode.write) return;
    assertExpectations(argv, { pending: pending.length });
    const applied = await executor.executePendingMigrations();
    console.log(`Đã chạy: ${applied.length}`);
    applied.forEach((m) => console.log(`  [X] ${m.name}`));
  } finally {
    await ds.destroy();
  }
}

main().catch((error) => {
  if (
    error instanceof ScriptEnvError ||
    error instanceof CommissionFixGuardError
  ) {
    console.error(`❌ ${error.message}`);
    process.exit(2);
  }
  console.error(error);
  process.exit(1);
});
