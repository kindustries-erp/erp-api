import { MigrationInterface, QueryRunner } from 'typeorm';

const ACCOUNTS = 'chart_of_accounts_management';
const RULES = 'account_classification_rules';

/**
 * Danh mục tài khoản V2 và quy tắc ánh xạ phân loại (hóa đơn, dòng tiền) sang tài khoản.
 * `account_code` unique toàn phần (kể cả dòng đã xóa mềm) vì còn soi sang
 * `erp_chart_of_accounts`, bảng này cũng unique toàn phần.
 */
export class CreateChartOfAccountsManagement20261213120000 implements MigrationInterface {
  name = 'CreateChartOfAccountsManagement20261213120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${ACCOUNTS}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "account_code" varchar(50) NOT NULL,
        "account_name" varchar(255) NOT NULL,
        "account_type" varchar(50) NOT NULL DEFAULT 'ASSET',
        "parent_id" uuid,
        "description" text,
        "is_active" boolean NOT NULL DEFAULT true,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_chart_of_accounts_management" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_chart_of_accounts_management_code" UNIQUE ("account_code"),
        CONSTRAINT "CHK_chart_of_accounts_management_extra_data"
          CHECK (jsonb_typeof("extra_data") = 'object'),
        CONSTRAINT "FK_chart_of_accounts_management_parent"
          FOREIGN KEY ("parent_id") REFERENCES "${ACCOUNTS}"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_chart_of_accounts_management_parent"
        ON "${ACCOUNTS}" ("parent_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_chart_of_accounts_management_is_deleted"
        ON "${ACCOUNTS}" ("is_deleted")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${RULES}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "scope" varchar(40) NOT NULL,
        "direction" varchar(10) NOT NULL,
        "classification_code" varchar(100) NOT NULL,
        "debit_account_id" uuid,
        "credit_account_id" uuid,
        "vat_account_id" uuid,
        "note" text,
        "is_active" boolean NOT NULL DEFAULT true,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_account_classification_rules" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_account_classification_rules_scope"
          CHECK ("scope" IN ('INVOICE', 'CASHFLOW')),
        CONSTRAINT "CHK_account_classification_rules_direction"
          CHECK ("direction" IN ('IN', 'OUT')),
        CONSTRAINT "CHK_account_classification_rules_extra_data"
          CHECK (jsonb_typeof("extra_data") = 'object'),
        CONSTRAINT "FK_account_classification_rules_debit"
          FOREIGN KEY ("debit_account_id") REFERENCES "${ACCOUNTS}"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_account_classification_rules_credit"
          FOREIGN KEY ("credit_account_id") REFERENCES "${ACCOUNTS}"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_account_classification_rules_vat"
          FOREIGN KEY ("vat_account_id") REFERENCES "${ACCOUNTS}"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_account_classification_rules_key"
        ON "${RULES}" ("scope", "direction", "classification_code")
        WHERE "is_deleted" = false
    `);
    for (const column of [
      'debit_account_id',
      'credit_account_id',
      'vat_account_id',
    ]) {
      await queryRunner.query(`
        CREATE INDEX IF NOT EXISTS "IDX_account_classification_rules_${column}"
          ON "${RULES}" ("${column}")
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "${RULES}"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "${ACCOUNTS}"`);
  }
}
