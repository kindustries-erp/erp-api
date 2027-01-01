import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'reconciliation_batches_garage';
const INDEX = 'IDX_reconciliation_batches_garage_web';

/** Đối soát garage trên web: nguồn của lô (file hoặc web) và bản nháp theo người trên lô EXPORT. */
export class AddReconciliationWebDraft20261231110000 implements MigrationInterface {
  name = 'AddReconciliationWebDraft20261231110000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "${TABLE}"
        ADD COLUMN IF NOT EXISTS "channel" varchar(10) NOT NULL DEFAULT 'FILE',
        ADD COLUMN IF NOT EXISTS "draft" jsonb,
        ADD COLUMN IF NOT EXISTS "draft_version" integer NOT NULL DEFAULT 0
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
        DROP COLUMN IF EXISTS "draft_version",
        DROP COLUMN IF EXISTS "draft",
        DROP COLUMN IF EXISTS "channel"
    `);
  }
}
