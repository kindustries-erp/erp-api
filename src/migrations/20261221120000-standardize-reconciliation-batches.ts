import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_FINANCE = 'finance_reconciliation_batches';
const FINANCE = 'reconciliation_batches_finance';
const GARAGE = 'reconciliation_batches_garage';
const TABLES = [FINANCE, GARAGE];

/** Đổi tên ràng buộc và index của bảng lô sao kê theo tên bảng mới. */
const FINANCE_RENAMES: [string, string, 'CONSTRAINT' | 'INDEX'][] = [
  [
    'PK_finance_reconciliation_batches',
    'PK_reconciliation_batches_finance',
    'CONSTRAINT',
  ],
  [
    'FK_finance_reconciliation_batches_parent',
    'FK_reconciliation_batches_finance_parent',
    'CONSTRAINT',
  ],
  [
    'IDX_finance_reconciliation_batches_created',
    'IDX_reconciliation_batches_finance_created',
    'INDEX',
  ],
];

const GIN_INDEX = 'IDX_reconciliation_batches_garage_case_ids';

/**
 * Chuẩn hóa bảng lô đối chiếu theo `reconciliation-core`:
 * - đổi `finance_reconciliation_batches` thành `reconciliation_batches_finance` (rule `<gốc>_<hậu tố>`);
 * - thêm `change_count`, `applied_count` cho cả hai bảng, tính lại từ `changes` để lịch sử không phải
 *   đọc jsonb;
 * - index GIN cho lọc lịch sử garage theo PDV (`case_ids @> ...`).
 */
export class StandardizeReconciliationBatches20261221120000 implements MigrationInterface {
  name = 'StandardizeReconciliationBatches20261221120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE IF EXISTS "${OLD_FINANCE}" RENAME TO "${FINANCE}"`,
    );
    for (const [from, to, type] of FINANCE_RENAMES) {
      await queryRunner.query(
        type === 'INDEX'
          ? `ALTER INDEX IF EXISTS "${from}" RENAME TO "${to}"`
          : `ALTER TABLE "${FINANCE}" RENAME CONSTRAINT "${from}" TO "${to}"`,
      );
    }
    for (const table of TABLES) {
      await queryRunner.query(`
        ALTER TABLE "${table}"
          ADD COLUMN IF NOT EXISTS "change_count" integer NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS "applied_count" integer NOT NULL DEFAULT 0
      `);
      await queryRunner.query(`
        UPDATE "${table}" SET
          "change_count" = jsonb_array_length("changes"),
          "applied_count" = (
            SELECT count(*) FROM jsonb_array_elements("changes") e
             WHERE (e->>'applied')::boolean IS TRUE
          )
      `);
    }
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "${GIN_INDEX}"
        ON "${GARAGE}" USING gin ("case_ids")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "${GIN_INDEX}"`);
    for (const table of TABLES) {
      await queryRunner.query(`
        ALTER TABLE "${table}"
          DROP COLUMN IF EXISTS "applied_count",
          DROP COLUMN IF EXISTS "change_count"
      `);
    }
    for (const [from, to, type] of [...FINANCE_RENAMES].reverse()) {
      await queryRunner.query(
        type === 'INDEX'
          ? `ALTER INDEX IF EXISTS "${to}" RENAME TO "${from}"`
          : `ALTER TABLE "${FINANCE}" RENAME CONSTRAINT "${to}" TO "${from}"`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE IF EXISTS "${FINANCE}" RENAME TO "${OLD_FINANCE}"`,
    );
  }
}
