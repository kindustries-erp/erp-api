import { MigrationInterface, QueryRunner } from 'typeorm';

const MOVEMENTS = 'fixed_asset_movements_finance';
const COUNTS = 'fixed_asset_counts_finance';
const COUNT_LINES = 'fixed_asset_count_lines_finance';

/** Điều chuyển, điều chỉnh giá gốc, thanh lý, báo mất và kiểm kê tài sản (KINDU-6406). */
export class CreateFixedAssetMovementsFinance20261226150000 implements MigrationInterface {
  name = 'CreateFixedAssetMovementsFinance20261226150000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${MOVEMENTS}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "movement_no" varchar(32) NOT NULL,
        "movement_type" varchar(16) NOT NULL,
        "movement_date" date NOT NULL,
        "asset_id" uuid NOT NULL REFERENCES "fixed_assets_finance" ("id"),
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "to_branch_id" uuid REFERENCES "branches_management" ("id"),
        "original_cost" numeric(18,2) NOT NULL,
        "accumulated" numeric(18,2) NOT NULL,
        "delta" numeric(18,2) NOT NULL DEFAULT 0,
        "offset_account_id" uuid REFERENCES "chart_of_accounts_management" ("id"),
        "reason" text NOT NULL,
        "before" jsonb NOT NULL DEFAULT '{}',
        "status" varchar(16) NOT NULL DEFAULT 'POSTED',
        "cancelled_by" uuid,
        "cancelled_at" timestamptz,
        "cancel_reason" text,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ck_fixed_asset_movements_type"
          CHECK ("movement_type" IN ('TRANSFER', 'ADJUST', 'DISPOSAL', 'LOSS')),
        CONSTRAINT "ck_fixed_asset_movements_status" CHECK ("status" IN ('POSTED', 'CANCELLED')),
        CONSTRAINT "ck_fixed_asset_movements_transfer"
          CHECK ("movement_type" <> 'TRANSFER' OR "to_branch_id" IS NOT NULL)
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_fixed_asset_movements_no" ON "${MOVEMENTS}" ("movement_no")`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_fixed_asset_movements_asset" ON "${MOVEMENTS}" ("asset_id", "created_at")`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_fixed_asset_movements_branch_date" ON "${MOVEMENTS}" ("branch_id", "movement_date")`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${COUNTS}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "count_no" varchar(32) NOT NULL,
        "count_date" date NOT NULL,
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "status" varchar(16) NOT NULL DEFAULT 'DRAFT',
        "note" text,
        "closed_by" uuid,
        "closed_at" timestamptz,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ck_fixed_asset_counts_status" CHECK ("status" IN ('DRAFT', 'CLOSED'))
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_fixed_asset_counts_no" ON "${COUNTS}" ("count_no")`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${COUNT_LINES}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "count_id" uuid NOT NULL REFERENCES "${COUNTS}" ("id") ON DELETE CASCADE,
        "asset_id" uuid NOT NULL REFERENCES "fixed_assets_finance" ("id"),
        "result" varchar(16),
        "note" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ux_fixed_asset_count_lines_asset" UNIQUE ("count_id", "asset_id"),
        CONSTRAINT "ck_fixed_asset_count_lines_result"
          CHECK ("result" IS NULL OR "result" IN ('FOUND', 'DAMAGED', 'MISSING'))
      )
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    const [used] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${MOVEMENTS}" WHERE "status" = 'POSTED'`,
    )) as { count: number }[];
    if (used?.count > 0) {
      throw new Error(
        `Còn ${used.count} phiếu biến động tài sản, không gỡ bảng được`,
      );
    }
    for (const table of [COUNT_LINES, COUNTS, MOVEMENTS]) {
      await q.query(`DROP TABLE IF EXISTS "${table}"`);
    }
  }
}
