import { MigrationInterface, QueryRunner } from 'typeorm';

const RUNS = 'fixed_asset_runs_finance';
const LINES = 'fixed_asset_run_lines_finance';

/**
 * Kỳ khấu hao và phân bổ (KINDU-6398): mỗi chi nhánh mỗi tháng một kỳ đã chốt, mỗi tài sản mỗi tháng một dòng.
 * Bỏ chốt xóa mềm kỳ và xóa dòng, chốt lại sinh kỳ mới nên bút toán cũ không bị dùng lại.
 */
export class CreateFixedAssetRunsFinance20261226140000 implements MigrationInterface {
  name = 'CreateFixedAssetRunsFinance20261226140000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${RUNS}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "period" date NOT NULL,
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "total_amount" numeric(18,2) NOT NULL DEFAULT 0,
        "asset_count" int NOT NULL DEFAULT 0,
        "posted_by" uuid,
        "posted_at" timestamptz NOT NULL DEFAULT now(),
        "reopened_by" uuid,
        "reopened_at" timestamptz,
        "reopen_reason" text,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ck_fixed_asset_runs_period" CHECK (
          extract(day FROM "period") = 1 AND "period" >= DATE '2027-01-01')
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_fixed_asset_runs_branch_period"
         ON "${RUNS}" ("branch_id", "period") WHERE "is_deleted" = false`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${LINES}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "run_id" uuid NOT NULL REFERENCES "${RUNS}" ("id") ON DELETE CASCADE,
        "asset_id" uuid NOT NULL REFERENCES "fixed_assets_finance" ("id"),
        "period" date NOT NULL,
        "amount" numeric(18,2) NOT NULL,
        "accumulated_after" numeric(18,2) NOT NULL,
        "invoice_flag" smallint NOT NULL,
        "accumulated_account_id" uuid NOT NULL REFERENCES "chart_of_accounts_management" ("id"),
        "splits" jsonb NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ux_fixed_asset_run_lines_asset_period" UNIQUE ("asset_id", "period"),
        CONSTRAINT "ck_fixed_asset_run_lines_amount" CHECK ("amount" >= 0)
      )
    `);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_fixed_asset_run_lines_run" ON "${LINES}" ("run_id")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    const [used] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${RUNS}" WHERE "is_deleted" = false`,
    )) as { count: number }[];
    if (used?.count > 0) {
      throw new Error(
        `Còn ${used.count} kỳ khấu hao đã chốt, không gỡ bảng được`,
      );
    }
    await q.query(`DROP TABLE IF EXISTS "${LINES}"`);
    await q.query(`DROP TABLE IF EXISTS "${RUNS}"`);
  }
}
