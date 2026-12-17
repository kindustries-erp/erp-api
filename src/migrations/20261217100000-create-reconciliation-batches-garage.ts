import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'reconciliation_batches_garage';

/**
 * Lô đối chiếu thu chi phiếu dịch vụ garage bằng file (tải ra, upload, hoàn tác).
 * Lô chỉ thêm và đổi trạng thái, không xóa: dùng để tra soát và hoàn tác.
 */
export class CreateReconciliationBatchesGarage20261217100000 implements MigrationInterface {
  name = 'CreateReconciliationBatchesGarage20261217100000';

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
        "branch_id" uuid,
        "date_from" date,
        "date_to" date,
        "case_ids" jsonb NOT NULL DEFAULT '[]',
        "file_name" varchar(255),
        "file_attachment_id" uuid,
        "snapshot" jsonb NOT NULL DEFAULT '{}',
        "changes" jsonb NOT NULL DEFAULT '[]',
        "actor_id" varchar(64),
        "applied_at" timestamptz,
        CONSTRAINT "PK_reconciliation_batches_garage" PRIMARY KEY ("id"),
        CONSTRAINT "FK_reconciliation_batches_garage_parent"
          FOREIGN KEY ("parent_id") REFERENCES "${TABLE}"("id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reconciliation_batches_garage_created"
        ON "${TABLE}" ("created_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reconciliation_batches_garage_parent"
        ON "${TABLE}" ("parent_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "${TABLE}"`);
  }
}
