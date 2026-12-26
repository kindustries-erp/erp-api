import { MigrationInterface, QueryRunner } from 'typeorm';

const CATEGORIES = 'fixed_asset_categories_finance';
const ASSETS = 'fixed_assets_finance';
const ALLOCATIONS = 'fixed_asset_allocations_finance';
const EVENTS = 'fixed_asset_events_finance';
const ORDER_LINES = 'proc_order_lines_erp';
const ORDER_LINE_FK = 'fk_proc_order_lines_erp_asset_category';

const accountId = (code: string) => `(
  SELECT "id" FROM "chart_of_accounts_management"
   WHERE "account_code" = '${code}' AND "is_deleted" = false LIMIT 1)`;

/** [mã, tên, loại, số tháng, ngưỡng giá trị]. Khung thời gian theo TT45; CCDC phân bổ tối đa 36 tháng. */
const SEED = [
  ['MMTB', 'Máy móc, thiết bị', 'FIXED_ASSET', 60],
  ['PTVT', 'Phương tiện vận tải', 'FIXED_ASSET', 72],
  ['TBVP', 'Thiết bị, dụng cụ quản lý', 'FIXED_ASSET', 36],
  ['NCVK', 'Nhà cửa, vật kiến trúc', 'FIXED_ASSET', 120],
  ['TSK', 'Tài sản cố định khác', 'FIXED_ASSET', 48],
  ['DCSC', 'Dụng cụ sửa chữa', 'TOOL', 24],
  ['DDVP', 'Đồ dùng văn phòng', 'TOOL', 24],
] as const;

/**
 * Sổ tài sản cố định và công cụ dụng cụ (KINDU-6392): nhóm tài sản, thẻ, tỷ lệ chia chi phí và lịch sử.
 * Thẻ thuộc một chi nhánh và một sổ (có hoặc không hóa đơn). Quyền `fixed_assets` chép theo `journal_entries`.
 */
export class CreateFixedAssetsFinance20261226130000 implements MigrationInterface {
  name = 'CreateFixedAssetsFinance20261226130000';

  public async up(q: QueryRunner): Promise<void> {
    await this.createCategories(q);
    await this.createAssets(q);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${ALLOCATIONS}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "asset_id" uuid NOT NULL REFERENCES "${ASSETS}" ("id") ON DELETE CASCADE,
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "expense_account_id" uuid REFERENCES "chart_of_accounts_management" ("id"),
        "percent" numeric(6,3) NOT NULL,
        "sort" int NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ck_fixed_asset_allocations_percent" CHECK ("percent" > 0 AND "percent" <= 100)
      )
    `);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_fixed_asset_allocations_asset" ON "${ALLOCATIONS}" ("asset_id", "sort")`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${EVENTS}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "asset_id" uuid NOT NULL REFERENCES "${ASSETS}" ("id") ON DELETE CASCADE,
        "event_type" varchar(32) NOT NULL,
        "event_date" date NOT NULL,
        "note" text,
        "actor_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_fixed_asset_events_asset" ON "${EVENTS}" ("asset_id", "created_at")`,
    );
    await q.query(
      `ALTER TABLE "${ORDER_LINES}" ADD CONSTRAINT "${ORDER_LINE_FK}"
         FOREIGN KEY ("asset_category_id") REFERENCES "${CATEGORIES}" ("id")`,
    );
    await this.seed(q);
  }

  public async down(q: QueryRunner): Promise<void> {
    const [used] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${ASSETS}" WHERE "is_deleted" = false AND "status" <> 'DRAFT'`,
    )) as { count: number }[];
    if (used?.count > 0) {
      throw new Error(
        `Còn ${used.count} thẻ tài sản đã đưa vào dùng, không gỡ bảng được`,
      );
    }
    await q.query(
      `ALTER TABLE "${ORDER_LINES}" DROP CONSTRAINT IF EXISTS "${ORDER_LINE_FK}"`,
    );
    await q.query(
      `UPDATE "${ORDER_LINES}" SET "asset_category_id" = NULL WHERE "asset_category_id" IS NOT NULL`,
    );
    await q.query(
      `DELETE FROM "rbac_permissions" WHERE "resource" = 'fixed_assets'`,
    );
    for (const table of [EVENTS, ALLOCATIONS, ASSETS, CATEGORIES]) {
      await q.query(`DROP TABLE IF EXISTS "${table}"`);
    }
  }

  private async createCategories(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${CATEGORIES}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "code" varchar(32) NOT NULL,
        "name" varchar(255) NOT NULL,
        "asset_class" varchar(16) NOT NULL,
        "default_months" int NOT NULL,
        "threshold_amount" numeric(18,2) NOT NULL DEFAULT 30000000,
        "asset_account_id" uuid REFERENCES "chart_of_accounts_management" ("id"),
        "accumulated_account_id" uuid REFERENCES "chart_of_accounts_management" ("id"),
        "expense_account_id" uuid REFERENCES "chart_of_accounts_management" ("id"),
        "note" text,
        "is_active" boolean NOT NULL DEFAULT true,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ck_fixed_asset_categories_class" CHECK ("asset_class" IN ('FIXED_ASSET', 'TOOL')),
        CONSTRAINT "ck_fixed_asset_categories_months" CHECK ("default_months" BETWEEN 1 AND 600)
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_fixed_asset_categories_code"
         ON "${CATEGORIES}" (upper("code")) WHERE "is_deleted" = false`,
    );
  }

  private async createAssets(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${ASSETS}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "asset_code" varchar(32) NOT NULL,
        "name" varchar(255) NOT NULL,
        "asset_class" varchar(16) NOT NULL,
        "category_id" uuid REFERENCES "${CATEGORIES}" ("id"),
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "invoice_flag" smallint NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'DRAFT',
        "source_type" varchar(16) NOT NULL,
        "order_id" uuid REFERENCES "proc_orders_erp" ("id"),
        "acceptance_id" uuid REFERENCES "proc_order_acceptances_erp" ("id"),
        "unit_no" int,
        "supplier_id" uuid,
        "supplier_name" varchar(255),
        "original_cost" numeric(18,2) NOT NULL,
        "months" int,
        "monthly_amount" numeric(18,2) NOT NULL DEFAULT 0,
        "in_use_date" date,
        "start_period" date,
        "opening_months" int NOT NULL DEFAULT 0,
        "opening_accumulated" numeric(18,2) NOT NULL DEFAULT 0,
        "accumulated" numeric(18,2) NOT NULL DEFAULT 0,
        "charged_months" int NOT NULL DEFAULT 0,
        "charged_through" date,
        "asset_account_id" uuid REFERENCES "chart_of_accounts_management" ("id"),
        "accumulated_account_id" uuid REFERENCES "chart_of_accounts_management" ("id"),
        "expense_account_id" uuid REFERENCES "chart_of_accounts_management" ("id"),
        "holder_employee_id" uuid,
        "holder_name" varchar(255),
        "location" varchar(255),
        "serial_no" varchar(128),
        "note" text,
        "disposed_at" date,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ck_fixed_assets_class" CHECK ("asset_class" IN ('FIXED_ASSET', 'TOOL')),
        CONSTRAINT "ck_fixed_assets_flag" CHECK ("invoice_flag" IN (0, 1)),
        CONSTRAINT "ck_fixed_assets_status" CHECK ("status" IN ('DRAFT', 'IN_USE', 'DISPOSED')),
        CONSTRAINT "ck_fixed_assets_source" CHECK (
          ("source_type" = 'PURCHASE' AND "acceptance_id" IS NOT NULL AND "unit_no" IS NOT NULL)
          OR ("source_type" = 'OPENING' AND "acceptance_id" IS NULL)),
        CONSTRAINT "ck_fixed_assets_amounts" CHECK (
          "original_cost" >= 0 AND "accumulated" >= 0 AND "accumulated" <= "original_cost"),
        CONSTRAINT "ck_fixed_assets_in_use" CHECK (
          "status" = 'DRAFT' OR ("months" > 0 AND "in_use_date" IS NOT NULL AND "start_period" IS NOT NULL
            AND "asset_account_id" IS NOT NULL AND "accumulated_account_id" IS NOT NULL
            AND "expense_account_id" IS NOT NULL))
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_fixed_assets_code" ON "${ASSETS}" (upper("asset_code")) WHERE "is_deleted" = false`,
    );
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_fixed_assets_acceptance_unit"
         ON "${ASSETS}" ("acceptance_id", "unit_no") WHERE "is_deleted" = false AND "acceptance_id" IS NOT NULL`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_fixed_assets_branch_status" ON "${ASSETS}" ("branch_id", "status") WHERE "is_deleted" = false`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_fixed_assets_order" ON "${ASSETS}" ("order_id")`,
    );
  }

  private async seed(q: QueryRunner): Promise<void> {
    for (const [code, name, assetClass, months] of SEED) {
      const fixed = assetClass === 'FIXED_ASSET';
      await q.query(
        `INSERT INTO "${CATEGORIES}"
           ("code", "name", "asset_class", "default_months", "asset_account_id", "accumulated_account_id", "expense_account_id")
         VALUES ($1, $2, $3, $4, ${accountId(fixed ? '211' : '242')},
                 ${accountId(fixed ? '214' : '242')}, ${accountId(fixed ? '6424' : '6423')})`,
        [code, name, assetClass, months],
      );
    }
    await q.query(`
      INSERT INTO "rbac_permissions"
        ("id", "role_id", "resource", "action", "conditions", "created_at", "updated_at")
      SELECT uuid_generate_v4(), p."role_id", 'fixed_assets', p."action", p."conditions", now(), now()
        FROM "rbac_permissions" p
       WHERE p."resource" = 'journal_entries'
         AND NOT EXISTS (
           SELECT 1 FROM "rbac_permissions" x
            WHERE x."role_id" = p."role_id" AND x."resource" = 'fixed_assets' AND x."action" = p."action")
    `);
  }
}
