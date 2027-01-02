import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'reconciliation_batches_finance';
const INDEX = 'IDX_reconciliation_batches_finance_web';

/** Đối soát sao kê, hóa đơn trên web: nguồn của lô, chi nhánh và bản nháp theo người trên lô EXPORT. */
export class AddFinanceReconciliationWebDraft20270101200000 implements MigrationInterface {
  name = 'AddFinanceReconciliationWebDraft20270101200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "${TABLE}"
        ADD COLUMN IF NOT EXISTS "channel" varchar(10) NOT NULL DEFAULT 'FILE',
        ADD COLUMN IF NOT EXISTS "draft" jsonb,
        ADD COLUMN IF NOT EXISTS "draft_version" integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "branch_id" uuid
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "${INDEX}"
        ON "${TABLE}" ("actor_id", "channel", "kind")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "${INDEX}"`);
    await queryRunner.query(`
      ALTER TABLE "${TABLE}"
        DROP COLUMN IF EXISTS "branch_id",
        DROP COLUMN IF EXISTS "draft_version",
        DROP COLUMN IF EXISTS "draft",
        DROP COLUMN IF EXISTS "channel"
    `);
  }
}
