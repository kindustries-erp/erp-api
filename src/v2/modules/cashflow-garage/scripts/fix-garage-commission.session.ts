/**
 * Phiên DB chung cho các bước `fix-garage-commission-*`: env tường minh, in `current_database()`, một
 * transaction (SERIALIZABLE khi ghi, READ ONLY khi dry-run), lỗi thì ROLLBACK. Dùng DataSource TypeORM
 * của `src/db/data-source` (chỉ mở kết nối, không khởi động app, không chạy migration) để các bước gọi
 * lại helper của app trên cùng `EntityManager`.
 */
import type { DataSource, EntityManager } from 'typeorm';
import {
  resolveScriptEnv,
  ScriptEnvError,
} from '../../../../common/scripts/load-script-env';
import {
  CommissionFixGuardError,
  type CommissionFixMode,
  resolveCommissionFixMode,
} from '../helpers/fix-garage-commission.guard';

export interface CommissionFixContext {
  manager: EntityManager;
  /** `manager.query`, trả về mảng dòng. */
  query: <T = Record<string, any>>(
    sql: string,
    params?: unknown[],
  ) => Promise<T[]>;
  /** Dạng `pg` (`rows`, `rowCount`) cho các bước viết SQL thuần. */
  client: {
    query: (
      sql: string,
      params?: unknown[],
    ) => Promise<{ rows: any[]; rowCount: number }>;
  };
  db: string;
  mode: CommissionFixMode;
  argv: string[];
}

export async function runCommissionFixStep(
  step: string,
  fn: (ctx: CommissionFixContext) => Promise<void>,
  options: {
    readOnly?: boolean;
    /** Dry-run vẫn chạy lệnh ghi trong transaction SERIALIZABLE rồi ROLLBACK (bước cần ghi tạm để tính). */
    simulate?: boolean;
  } = {},
): Promise<void> {
  const argv = process.argv.slice(2);
  try {
    const scriptEnv = resolveScriptEnv({ argv });
    if (!scriptEnv.explicit) {
      throw new ScriptEnvError(
        'Chỉ định file env tường minh: .env.<tenant>-<stage> | --env=<file> | --target=<tenant>-<stage>',
      );
    }
    if (options.readOnly && argv.includes('--apply')) {
      throw new CommissionFixGuardError(`Bước ${step} chỉ đọc; bỏ --apply.`);
    }
    const mode = resolveCommissionFixMode(argv, scriptEnv.dbName);
    console.log(`BƯỚC: ${step}`);
    console.log(`ENV : ${scriptEnv.envSource}`);
    console.log(
      `DB  : ${scriptEnv.dbLabel}${scriptEnv.isProduction ? ' [PRODUCTION]' : ''}`,
    );
    console.log(`MODE: ${mode.message}`);

    // Nạp sau khi env đã resolve để DataSource đọc đúng DATABASE_URL.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
    const ds: DataSource = require('../../../../db/data-source').default;
    await ds.initialize();
    const qr = ds.createQueryRunner();
    await qr.connect();
    const query = <T>(sql: string, params?: unknown[]) =>
      qr.manager.query(sql, params) as Promise<T[]>;
    try {
      const [{ db }] = await query<{ db: string }>(
        'SELECT current_database() AS db',
      );
      console.log(`📌 current_database() = ${db}\n`);
      if (mode.write && db !== scriptEnv.dbName) {
        throw new CommissionFixGuardError(
          `DB thực tế ${db} khác DB trong env ${scriptEnv.dbName}; không ghi.`,
        );
      }
      const writable = mode.write || !!options.simulate;
      await qr.startTransaction(writable ? 'SERIALIZABLE' : undefined);
      if (!writable) await query('SET TRANSACTION READ ONLY');
      const client = {
        query: async (sql: string, params?: unknown[]) => {
          const rows = await query<any>(sql, params);
          return { rows, rowCount: rows.length };
        },
      };
      await fn({ manager: qr.manager, query, client, db, mode, argv });
      if (mode.write) await qr.commitTransaction();
      else await qr.rollbackTransaction();
      console.log(
        mode.write
          ? '\nĐã ghi (một transaction).'
          : options.readOnly
            ? '\nChỉ đọc: không ghi DB.'
            : options.simulate
              ? '\nDRY-RUN: đã chạy thử trong transaction rồi ROLLBACK, không có thay đổi nào được ghi.'
              : '\nDRY-RUN: không ghi DB. Ghi cần --apply --confirm=<tên DB> và các --expect-* ở trên.',
      );
    } catch (error) {
      if (qr.isTransactionActive) {
        await qr.rollbackTransaction().catch(() => undefined);
      }
      throw error;
    } finally {
      await qr.release();
      await ds.destroy();
    }
  } catch (error) {
    if (
      error instanceof ScriptEnvError ||
      error instanceof CommissionFixGuardError
    ) {
      console.error(`❌ ${error.message}`);
      process.exit(2);
    }
    console.error(error);
    process.exit(1);
  }
}
