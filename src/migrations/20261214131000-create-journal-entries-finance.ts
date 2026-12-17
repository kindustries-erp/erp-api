import { MigrationInterface, QueryRunner } from 'typeorm';

const ENTRIES = 'journal_entries_finance';
const LINES = 'journal_entry_lines_finance';
const ACCOUNTS = 'chart_of_accounts_management';

export class CreateJournalEntriesFinance20261214131000 implements MigrationInterface {
  name = 'CreateJournalEntriesFinance20261214131000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${ENTRIES}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "entry_no" varchar(50),
        "source_type" varchar(20) NOT NULL,
        "source_id" uuid,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "origin" varchar(10) NOT NULL DEFAULT 'AUTO',
        "manually_edited" boolean NOT NULL DEFAULT false,
        "is_stale" boolean NOT NULL DEFAULT false,
        "entry_date" date NOT NULL,
        "document_date" date,
        "description" text,
        "subject_name" varchar(255),
        "reference" varchar(255),
        "total_amount" numeric(18,2) NOT NULL DEFAULT 0,
        "branch_ids" uuid[] NOT NULL DEFAULT '{}',
        "source_fingerprint" varchar(64),
        "warnings" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "created_by" uuid,
        "approved_by" uuid,
        "approved_at" timestamptz,
        "rejected_by" uuid,
        "rejected_at" timestamptz,
        "cancelled_by" uuid,
        "cancelled_at" timestamptz,
        "status_reason" text,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_${ENTRIES}" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_${ENTRIES}_source_type"
          CHECK ("source_type" IN ('INVOICE', 'BANK', 'CASH', 'MANUAL')),
        CONSTRAINT "CHK_${ENTRIES}_status"
          CHECK ("status" IN ('PENDING', 'POSTED', 'REJECTED', 'CANCELLED')),
        CONSTRAINT "CHK_${ENTRIES}_origin" CHECK ("origin" IN ('AUTO', 'MANUAL')),
        CONSTRAINT "CHK_${ENTRIES}_extra_data" CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_${ENTRIES}_entry_no"
        ON "${ENTRIES}" ("entry_no") WHERE "entry_no" IS NOT NULL
    `);
    // Một nguồn chỉ có một bút toán còn sống; bản bị từ chối hoặc đã hủy được giữ làm vết.
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_${ENTRIES}_live_source"
        ON "${ENTRIES}" ("source_type", "source_id")
        WHERE "is_deleted" = false AND "source_id" IS NOT NULL
          AND "status" IN ('PENDING', 'POSTED')
    `);
    for (const column of ['source_id', 'status', 'entry_date', 'is_deleted']) {
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "IDX_${ENTRIES}_${column}" ON "${ENTRIES}" ("${column}")`,
      );
    }
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${LINES}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "entry_id" uuid NOT NULL,
        "account_id" uuid NOT NULL,
        "branch_id" uuid,
        "debit" numeric(18,2) NOT NULL DEFAULT 0,
        "credit" numeric(18,2) NOT NULL DEFAULT 0,
        "description" text,
        "sort" integer NOT NULL DEFAULT 0,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        CONSTRAINT "PK_${LINES}" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_${LINES}_amount" CHECK ("debit" >= 0 AND "credit" >= 0),
        CONSTRAINT "FK_${LINES}_entry" FOREIGN KEY ("entry_id")
          REFERENCES "${ENTRIES}"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_${LINES}_account" FOREIGN KEY ("account_id")
          REFERENCES "${ACCOUNTS}"("id")
      )
    `);
    for (const column of ['entry_id', 'account_id']) {
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "IDX_${LINES}_${column}" ON "${LINES}" ("${column}")`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "${LINES}"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "${ENTRIES}"`);
  }
}
