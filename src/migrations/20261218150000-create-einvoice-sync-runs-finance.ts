import { MigrationInterface, QueryRunner } from 'typeorm';

const RUNS = 'einvoice_sync_runs_finance';
const LINES = 'einvoice_sync_run_lines_finance';

/**
 * Lượt đồng bộ hóa đơn và log từng dòng, để web theo dõi lượt đang chạy khi mở lại drawer
 * hay tải lại trang. Chỉ tạo bảng mới, không đụng bảng cũ.
 */
export class CreateEinvoiceSyncRunsFinance20261218150000 implements MigrationInterface {
  name = 'CreateEinvoiceSyncRunsFinance20261218150000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${RUNS}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "kind" varchar(32) NOT NULL,
        "direction" varchar(3),
        "trigger" varchar(16) NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'running',
        "current" int NOT NULL DEFAULT 0,
        "total" int NOT NULL DEFAULT 0,
        "last_message" text,
        "current_item" text,
        "last_seq" int NOT NULL DEFAULT 0,
        "started_by" uuid,
        "started_at" timestamptz NOT NULL,
        "finished_at" timestamptz,
        "heartbeat_at" timestamptz NOT NULL,
        CONSTRAINT "PK_einvoice_sync_runs_finance" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_einvoice_sync_runs_finance_status"
        ON "${RUNS}" ("status")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_einvoice_sync_runs_finance_started"
        ON "${RUNS}" ("started_at")
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${LINES}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "run_id" uuid NOT NULL,
        "seq" int NOT NULL,
        "stage" varchar(16) NOT NULL,
        "level" varchar(8) NOT NULL,
        "message" text NOT NULL,
        "current_item" text,
        "invoice_id" varchar(64),
        "current" int NOT NULL DEFAULT 0,
        "total" int NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_einvoice_sync_run_lines_finance" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_einvoice_sync_run_lines_finance_run_seq" UNIQUE ("run_id", "seq"),
        CONSTRAINT "FK_einvoice_sync_run_lines_finance_run"
          FOREIGN KEY ("run_id") REFERENCES "${RUNS}"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_einvoice_sync_run_lines_finance_run"
        ON "${LINES}" ("run_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "${LINES}"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "${RUNS}"`);
  }
}
