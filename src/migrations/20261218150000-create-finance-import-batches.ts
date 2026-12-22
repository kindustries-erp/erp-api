import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'finance_import_batches';

/**
 * Nhật ký các lần import sao kê NH / sổ quỹ V2. `id` chính là `cashflow_vouchers_management.import_batch_id`.
 * Lô cũ dựng lại từ các dòng còn hiệu lực (không có file gốc); chạy lại không nhân đôi nhờ ON CONFLICT.
 */
export class CreateFinanceImportBatches20261218150000 implements MigrationInterface {
  name = 'CreateFinanceImportBatches20261218150000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${TABLE}" (
        "id" uuid NOT NULL,
        "source_type" varchar(10) NOT NULL,
        "bank_account_id" uuid,
        "cash_book_id" uuid,
        "branch_id" uuid,
        "created_count" integer NOT NULL DEFAULT 0,
        "updated_count" integer NOT NULL DEFAULT 0,
        "skipped_count" integer NOT NULL DEFAULT 0,
        "date_from" date,
        "date_to" date,
        "created_by" varchar(64),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "rolled_back_at" timestamptz,
        "rolled_back_by" varchar(64),
        CONSTRAINT "PK_${TABLE}" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_${TABLE}_source_type" CHECK ("source_type" IN ('BANK', 'CASH')),
        CONSTRAINT "FK_${TABLE}_bank_account"
          FOREIGN KEY ("bank_account_id") REFERENCES "finance_bank_accounts"("id"),
        CONSTRAINT "FK_${TABLE}_cash_book"
          FOREIGN KEY ("cash_book_id") REFERENCES "finance_cash_books"("id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_${TABLE}_bank_account"
        ON "${TABLE}" ("bank_account_id", "created_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_${TABLE}_cash_book"
        ON "${TABLE}" ("cash_book_id", "created_at")
    `);
    await queryRunner.query(`
      INSERT INTO "${TABLE}" ("id", "source_type", "bank_account_id", "cash_book_id", "branch_id",
        "created_count", "date_from", "date_to", "created_by", "created_at")
      SELECT v."import_batch_id"::uuid, MIN(v."source_type"),
             MIN(v."bank_account_id"::text)::uuid, MIN(v."cash_book_id"::text)::uuid,
             MIN(v."branch_id"::text)::uuid, COUNT(*)::int,
             MIN(v."trans_date"), MAX(v."trans_date"),
             LEFT(MIN(v."created_by"::text), 64), MIN(v."created_at")
        FROM "cashflow_vouchers_management" v
       WHERE v."is_deleted" = false
         AND v."import_batch_id" ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       GROUP BY v."import_batch_id"
      ON CONFLICT ("id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "${TABLE}"`);
  }
}
