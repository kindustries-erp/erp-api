import { MigrationInterface, QueryRunner } from 'typeorm';

const WAREHOUSES = 'garage_warehouses';
const BALANCES = 'garage_stock_warehouse_balances';
const TRANSFERS = 'garage_stock_transfers';
const TRANSFER_LINES = 'garage_stock_transfer_lines';

/** Chứng từ kho có ô chọn kho; null là kho mặc định theo loại phiếu. */
const VOUCHER_TABLES = [
  'garage_stock_receipts',
  'garage_stock_issues',
  'garage_stock_adjustments',
  'goods_receipts_garage',
] as const;

/** Chi nhánh mặc định của garage, dùng cho số dư cũ không ghi chi nhánh. */
const DEFAULT_BRANCH = `(
  SELECT b."id" FROM "branches_management" b
   WHERE (b."is_garage_default" OR b."code" = 'PQ') AND b."is_deleted" = false
   ORDER BY b."is_garage_default" DESC LIMIT 1
)`;

/**
 * Nhiều kho trong một chi nhánh và phiếu điều chuyển kho Garage (KINDU-6243).
 * Kho chỉ theo dõi số lượng (`garage_stock_warehouse_balances`); giá trị và giá vốn vẫn ở số dư chi nhánh
 * (`garage_stock_balances`). Mỗi chi nhánh có sẵn một Kho chính và một kho Hàng đang chuyển; toàn bộ tồn và
 * giao dịch cũ gán vào Kho chính. Quyền hai resource mới chép theo `garage_stock_adjustments`.
 */
export class AddGarageWarehouses20261225160000 implements MigrationInterface {
  name = 'AddGarageWarehouses20261225160000';

  public async up(q: QueryRunner): Promise<void> {
    await this.assertBranchedBalances(q);
    await this.createWarehouses(q);
    await this.createBalances(q);
    await this.createTransfers(q);
    for (const table of VOUCHER_TABLES) {
      await q.query(
        `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "warehouse_id" uuid`,
      );
    }
    await this.backfill(q);
    await this.seedPermissions(q);
  }

  public async down(q: QueryRunner): Promise<void> {
    const [used] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${TRANSFERS}" WHERE "status" <> 'DRAFT'`,
    )) as { count: number }[];
    if (used?.count > 0) {
      throw new Error(
        `Còn ${used.count} phiếu điều chuyển đã gửi hoặc đã ghi sổ, gỡ bảng sẽ mất chứng từ của sổ kho`,
      );
    }
    await q.query(
      `DELETE FROM "rbac_permissions"
        WHERE "resource" IN ('garage_warehouses', 'garage_stock_transfers')`,
    );
    for (const table of VOUCHER_TABLES) {
      await q.query(
        `ALTER TABLE "${table}" DROP COLUMN IF EXISTS "warehouse_id"`,
      );
    }
    await q.query(
      `ALTER TABLE "garage_stock_transactions" DROP COLUMN IF EXISTS "warehouse_id"`,
    );
    for (const table of [TRANSFER_LINES, TRANSFERS, BALANCES, WAREHOUSES]) {
      await q.query(`DROP TABLE IF EXISTS "${table}"`);
    }
  }

  /** Tồn không ghi chi nhánh không biết thuộc kho nào: dừng lại để gán chi nhánh trước, không tự gộp. */
  private async assertBranchedBalances(q: QueryRunner): Promise<void> {
    const [orphan] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "garage_stock_balances"
        WHERE "branch_id" IS NULL AND "qty_on_hand" <> 0`,
    )) as { count: number }[];
    if (orphan?.count > 0) {
      throw new Error(
        `Còn ${orphan.count} dòng tồn garage chưa ghi chi nhánh. Hãy gán chi nhánh cho số dư và giao dịch trước khi tạo kho`,
      );
    }
  }

  private async createWarehouses(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${WAREHOUSES}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "branch_id" uuid NOT NULL,
        "code" varchar(32) NOT NULL,
        "name" varchar(255) NOT NULL,
        "purpose" varchar(16) NOT NULL,
        "is_default" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "note" text,
        "created_by" uuid,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ck_garage_warehouses_purpose"
          CHECK ("purpose" IN ('MAIN', 'WORKSHOP', 'DEFECT', 'TRANSIT')),
        CONSTRAINT "ck_garage_warehouses_default"
          CHECK (NOT "is_default" OR "purpose" = 'MAIN')
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "ux_garage_warehouses_branch_code"
        ON "${WAREHOUSES}" ("branch_id", upper("code")) WHERE "is_deleted" = false
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "ux_garage_warehouses_default"
        ON "${WAREHOUSES}" ("branch_id") WHERE "is_default" AND "is_deleted" = false
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "ux_garage_warehouses_transit"
        ON "${WAREHOUSES}" ("branch_id") WHERE "purpose" = 'TRANSIT' AND "is_deleted" = false
    `);
  }

  private async createBalances(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${BALANCES}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "ledger_scope" varchar(32) NOT NULL,
        "warehouse_id" uuid NOT NULL REFERENCES "${WAREHOUSES}" ("id"),
        "item_code" varchar(128) NOT NULL,
        "invoice_flag" smallint NOT NULL DEFAULT 0,
        "qty_on_hand" numeric(18,3) NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ux_garage_stock_warehouse_balances_key"
          UNIQUE ("ledger_scope", "warehouse_id", "item_code", "invoice_flag"),
        CONSTRAINT "ck_garage_stock_warehouse_balances_qty" CHECK ("qty_on_hand" >= 0)
      )
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "ix_garage_stock_warehouse_balances_item"
        ON "${BALANCES}" ("ledger_scope", "item_code")
    `);
    await q.query(
      `ALTER TABLE "garage_stock_transactions" ADD COLUMN IF NOT EXISTS "warehouse_id" uuid`,
    );
    await q.query(`
      CREATE INDEX IF NOT EXISTS "ix_garage_stock_transactions_warehouse"
        ON "garage_stock_transactions" ("warehouse_id", "item_code")
    `);
  }

  private async createTransfers(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${TRANSFERS}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "voucher_no" varchar(64) NOT NULL,
        "voucher_date" timestamptz NOT NULL,
        "branch_id" uuid NOT NULL,
        "to_branch_id" uuid NOT NULL,
        "from_warehouse_id" uuid NOT NULL REFERENCES "${WAREHOUSES}" ("id"),
        "to_warehouse_id" uuid NOT NULL REFERENCES "${WAREHOUSES}" ("id"),
        "route_label" varchar(600),
        "remarks" text,
        "total_amount" numeric(18,2) NOT NULL DEFAULT 0,
        "sent_at" timestamptz,
        "sent_by" uuid,
        "received_at" timestamptz,
        "received_by" uuid,
        "status" varchar(50) NOT NULL DEFAULT 'DRAFT',
        "created_by" uuid,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ck_garage_stock_transfers_warehouses"
          CHECK ("from_warehouse_id" <> "to_warehouse_id")
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "ux_garage_stock_transfers_voucher_no"
        ON "${TRANSFERS}" ("voucher_no")
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "ix_garage_stock_transfers_status"
        ON "${TRANSFERS}" ("status", "voucher_date")
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${TRANSFER_LINES}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "voucher_id" uuid NOT NULL REFERENCES "${TRANSFERS}" ("id") ON DELETE CASCADE,
        "line_no" integer NOT NULL,
        "item_code" varchar(128) NOT NULL,
        "item_name" varchar(255) NOT NULL,
        "unit" varchar(50) NOT NULL DEFAULT 'Cái',
        "qty" numeric(18,3) NOT NULL,
        "unit_cost" numeric(18,2),
        "amount" numeric(18,2) NOT NULL DEFAULT 0,
        "direction" varchar(3) NOT NULL,
        "notes" text
      )
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "ix_garage_stock_transfer_lines_voucher"
        ON "${TRANSFER_LINES}" ("voucher_id")
    `);
  }

  /** Kho sẵn có của mỗi chi nhánh, rồi gán tồn và giao dịch cũ vào Kho chính. */
  private async backfill(q: QueryRunner): Promise<void> {
    await q.query(`
      INSERT INTO "${WAREHOUSES}" ("branch_id", "code", "name", "purpose", "is_default")
      SELECT b."id", w."code", w."name", w."purpose", w."purpose" = 'MAIN'
        FROM (
          SELECT "id" FROM "branches_management" WHERE "is_deleted" = false
          UNION
          SELECT "branch_id" FROM "garage_stock_transactions" WHERE "branch_id" IS NOT NULL
          UNION
          SELECT "branch_id" FROM "garage_stock_balances" WHERE "branch_id" IS NOT NULL
        ) b
       CROSS JOIN (VALUES
         ('KC', 'Kho chính', 'MAIN'),
         ('DC', 'Hàng đang chuyển', 'TRANSIT')
       ) AS w("code", "name", "purpose")
      ON CONFLICT DO NOTHING
    `);
    await q.query(`
      INSERT INTO "${BALANCES}"
        ("ledger_scope", "warehouse_id", "item_code", "invoice_flag", "qty_on_hand")
      SELECT s."ledger_scope", w."id", s."item_code", s."invoice_flag", SUM(s."qty_on_hand")
        FROM "garage_stock_balances" s
        JOIN "${WAREHOUSES}" w
          ON w."branch_id" = COALESCE(s."branch_id", ${DEFAULT_BRANCH})
         AND w."is_default" AND w."is_deleted" = false
       GROUP BY 1, 2, 3, 4
      HAVING SUM(s."qty_on_hand") > 0
      ON CONFLICT DO NOTHING
    `);
    await q.query(`
      UPDATE "garage_stock_transactions" t
         SET "warehouse_id" = w."id"
        FROM "${WAREHOUSES}" w
       WHERE t."warehouse_id" IS NULL
         AND w."branch_id" = COALESCE(t."branch_id", ${DEFAULT_BRANCH})
         AND w."is_default" AND w."is_deleted" = false
    `);
  }

  private async seedPermissions(q: QueryRunner): Promise<void> {
    await q.query(`
      INSERT INTO "rbac_permissions"
        ("id", "role_id", "resource", "action", "conditions", "created_at", "updated_at")
      SELECT uuid_generate_v4(), p."role_id", t."resource", p."action", p."conditions", now(), now()
        FROM "rbac_permissions" p
       CROSS JOIN (VALUES ('garage_warehouses'), ('garage_stock_transfers')) AS t("resource")
       WHERE p."resource" = 'garage_stock_adjustments'
         AND NOT EXISTS (
           SELECT 1 FROM "rbac_permissions" x
            WHERE x."role_id" = p."role_id" AND x."resource" = t."resource"
              AND x."action" = p."action"
         )
    `);
    // Ô chọn kho nằm trên phiếu nhập và phiếu xuất: ai xem được hai phiếu này đều phải đọc được danh mục kho.
    await q.query(`
      INSERT INTO "rbac_permissions"
        ("id", "role_id", "resource", "action", "conditions", "created_at", "updated_at")
      SELECT DISTINCT ON (p."role_id")
             uuid_generate_v4(), p."role_id", 'garage_warehouses', 'read', p."conditions", now(), now()
        FROM "rbac_permissions" p
       WHERE p."resource" IN ('garage_goods_receipts', 'garage_stock_issues', 'garage_stock_ledger')
         AND p."action" = 'read'
         AND NOT EXISTS (
           SELECT 1 FROM "rbac_permissions" x
            WHERE x."role_id" = p."role_id" AND x."resource" = 'garage_warehouses'
              AND x."action" = 'read'
         )
    `);
  }
}
