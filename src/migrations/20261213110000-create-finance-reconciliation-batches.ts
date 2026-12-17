import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'finance_reconciliation_batches';
const LEDGER = 'finance_netoff_allocations';

/**
 * Lô đối chiếu bằng file (tải ra, upload, hoàn tác) và cột `batch_id` trên sổ cấn trừ.
 * Lô chỉ thêm và đổi trạng thái, không xóa: dùng để tra soát và hoàn tác.
 */
export class CreateFinanceReconciliationBatches20261213110000 implements MigrationInterface {
  name = 'CreateFinanceReconciliationBatches20261213110000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${TABLE}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "kind" varchar(10) NOT NULL,
        "status" varchar(10) NOT NULL,
        "parent_id" uuid,
        "source_type" varchar(10) NOT NULL,
        "account_id" uuid,
        "date_from" date NOT NULL,
        "date_to" date NOT NULL,
        "file_name" varchar(255),
        "file_attachment_id" uuid,
        "snapshot" jsonb NOT NULL DEFAULT '{}',
        "changes" jsonb NOT NULL DEFAULT '[]',
        "actor_id" varchar(64),
        "applied_at" timestamptz,
        CONSTRAINT "PK_finance_reconciliation_batches" PRIMARY KEY ("id"),
        CONSTRAINT "FK_finance_reconciliation_batches_parent"
          FOREIGN KEY ("parent_id") REFERENCES "${TABLE}"("id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_finance_reconciliation_batches_created"
        ON "${TABLE}" ("source_type", "created_at")
    `);
    await queryRunner.query(
      `ALTER TABLE "${LEDGER}" ADD COLUMN IF NOT EXISTS "batch_id" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "${LEDGER}" DROP COLUMN IF EXISTS "batch_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "${TABLE}"`);
  }
}
