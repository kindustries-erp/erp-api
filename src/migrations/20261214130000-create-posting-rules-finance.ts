import { MigrationInterface, QueryRunner } from 'typeorm';

const RULES = 'posting_rules_finance';
const LINES = 'posting_rule_lines_finance';
const ACCOUNTS = 'chart_of_accounts_management';

export class CreatePostingRulesFinance20261214130000 implements MigrationInterface {
  name = 'CreatePostingRulesFinance20261214130000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${RULES}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "scope" varchar(40) NOT NULL,
        "direction" varchar(10) NOT NULL,
        "classification_code" varchar(100) NOT NULL,
        "note" text,
        "is_active" boolean NOT NULL DEFAULT true,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_${RULES}" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_${RULES}_scope" CHECK ("scope" IN ('INVOICE', 'CASHFLOW')),
        CONSTRAINT "CHK_${RULES}_direction" CHECK ("direction" IN ('IN', 'OUT')),
        CONSTRAINT "CHK_${RULES}_extra_data" CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_${RULES}_key"
        ON "${RULES}" ("scope", "direction", "classification_code")
        WHERE "is_deleted" = false
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_${RULES}_is_deleted" ON "${RULES}" ("is_deleted")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${LINES}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "rule_id" uuid NOT NULL,
        "side" varchar(10) NOT NULL,
        "account_source" varchar(10) NOT NULL,
        "account_id" uuid,
        "amount_base" varchar(10) NOT NULL,
        "sort" integer NOT NULL DEFAULT 0,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        CONSTRAINT "PK_${LINES}" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_${LINES}_side" CHECK ("side" IN ('DEBIT', 'CREDIT')),
        CONSTRAINT "CHK_${LINES}_source" CHECK ("account_source" IN ('FIXED', 'MONEY')),
        CONSTRAINT "CHK_${LINES}_base" CHECK ("amount_base" IN ('TOTAL', 'PRE_VAT', 'VAT')),
        CONSTRAINT "FK_${LINES}_rule" FOREIGN KEY ("rule_id")
          REFERENCES "${RULES}"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_${LINES}_account" FOREIGN KEY ("account_id")
          REFERENCES "${ACCOUNTS}"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_${LINES}_rule" ON "${LINES}" ("rule_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "${LINES}"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "${RULES}"`);
  }
}
