import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tài khoản kế toán theo chi nhánh và hóa đơn (mã con `<gốc><XX><Y>`).
 * Chỉ thêm cột cho phép rỗng hoặc có mặc định và một bảng mới: dữ liệu cũ không đổi,
 * công tắc tách mặc định tắt nên hạch toán chạy như trước cho tới khi kế toán bật.
 * Bảng V1 không đổi.
 */
export class AccountDimensions20261220100000 implements MigrationInterface {
  name = 'AccountDimensions20261220100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "branches_management" ADD COLUMN IF NOT EXISTS "branch_no" character varying(2)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_branches_management_branch_no"
         ON "branches_management" ("branch_no")
         WHERE "is_deleted" = false AND "branch_no" IS NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "chart_of_accounts_management"
         ADD COLUMN IF NOT EXISTS "is_split" boolean NOT NULL DEFAULT false,
         ADD COLUMN IF NOT EXISTS "is_postable" boolean NOT NULL DEFAULT true,
         ADD COLUMN IF NOT EXISTS "base_account_id" uuid,
         ADD COLUMN IF NOT EXISTS "branch_id" uuid,
         ADD COLUMN IF NOT EXISTS "invoice_flag" smallint`,
    );
    await queryRunner.query(
      `ALTER TABLE "chart_of_accounts_management"
         ADD CONSTRAINT "FK_chart_of_accounts_management_base_account"
           FOREIGN KEY ("base_account_id") REFERENCES "chart_of_accounts_management"("id"),
         ADD CONSTRAINT "CHK_chart_of_accounts_management_invoice_flag"
           CHECK ("invoice_flag" IS NULL OR "invoice_flag" IN (0, 1)),
         ADD CONSTRAINT "CHK_chart_of_accounts_management_dimension"
           CHECK (("base_account_id" IS NULL AND "branch_id" IS NULL AND "invoice_flag" IS NULL)
               OR ("base_account_id" IS NOT NULL AND "branch_id" IS NOT NULL AND "invoice_flag" IS NOT NULL))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_chart_of_accounts_management_dimension"
         ON "chart_of_accounts_management" ("base_account_id", "branch_id", "invoice_flag")
         WHERE "is_deleted" = false AND "base_account_id" IS NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "journal_entry_lines_finance" ADD COLUMN IF NOT EXISTS "invoice_flag" smallint`,
    );
    await queryRunner.query(
      `ALTER TABLE "cashflow_vouchers_management" ADD COLUMN IF NOT EXISTS "has_invoice" boolean`,
    );

    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "item_groups_garage" (
         "id" uuid NOT NULL DEFAULT gen_random_uuid(),
         "group_code" character varying(32) NOT NULL,
         "group_name" character varying(255) NOT NULL,
         "inventory_account_id" uuid,
         "revenue_account_id" uuid,
         "cogs_account_id" uuid,
         "is_active" boolean NOT NULL DEFAULT true,
         "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
         "created_at" timestamptz NOT NULL DEFAULT now(),
         "updated_at" timestamptz NOT NULL DEFAULT now(),
         "is_deleted" boolean NOT NULL DEFAULT false,
         CONSTRAINT "PK_item_groups_garage" PRIMARY KEY ("id")
       )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_item_groups_garage_group_code"
         ON "item_groups_garage" ("group_code") WHERE "is_deleted" = false`,
    );
    await queryRunner.query(
      `ALTER TABLE "items_garage"
         ADD COLUMN IF NOT EXISTS "inventory_account_id" uuid,
         ADD COLUMN IF NOT EXISTS "revenue_account_id" uuid,
         ADD COLUMN IF NOT EXISTS "cogs_account_id" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "items_garage"
         DROP COLUMN IF EXISTS "inventory_account_id",
         DROP COLUMN IF EXISTS "revenue_account_id",
         DROP COLUMN IF EXISTS "cogs_account_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "item_groups_garage"`);
    await queryRunner.query(
      `ALTER TABLE "cashflow_vouchers_management" DROP COLUMN IF EXISTS "has_invoice"`,
    );
    await queryRunner.query(
      `ALTER TABLE "journal_entry_lines_finance" DROP COLUMN IF EXISTS "invoice_flag"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_chart_of_accounts_management_dimension"`,
    );
    await queryRunner.query(
      `ALTER TABLE "chart_of_accounts_management"
         DROP CONSTRAINT IF EXISTS "CHK_chart_of_accounts_management_dimension",
         DROP CONSTRAINT IF EXISTS "CHK_chart_of_accounts_management_invoice_flag",
         DROP CONSTRAINT IF EXISTS "FK_chart_of_accounts_management_base_account"`,
    );
    await queryRunner.query(
      `ALTER TABLE "chart_of_accounts_management"
         DROP COLUMN IF EXISTS "invoice_flag",
         DROP COLUMN IF EXISTS "branch_id",
         DROP COLUMN IF EXISTS "base_account_id",
         DROP COLUMN IF EXISTS "is_postable",
         DROP COLUMN IF EXISTS "is_split"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_branches_management_branch_no"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches_management" DROP COLUMN IF EXISTS "branch_no"`,
    );
  }
}
