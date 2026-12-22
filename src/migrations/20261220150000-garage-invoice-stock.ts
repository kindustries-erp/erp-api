import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Kho hóa đơn garage (Chặng B `garage-stock-flow`): ba bảng sổ riêng `garage_invoice_stock_*` cùng cấu trúc
 * sổ kho thật, bảng liên kết dòng hóa đơn với mã hàng và bảng tên hàng đã học. Không đụng bảng hóa đơn,
 * không đụng sổ `garage_stock_*`. Cấp quyền resource `garage_invoice_stock`: xem theo `garage_stock_ledger`,
 * ghép tay theo quyền sửa `garage_stock_issues`.
 */
export class GarageInvoiceStock20261220150000 implements MigrationInterface {
  name = 'GarageInvoiceStock20261220150000';

  private readonly resource = 'garage_invoice_stock';
  private readonly grants: Array<[source: string, action: string]> = [
    ['garage_stock_ledger', 'read'],
    ['garage_stock_issues', 'update'],
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "garage_invoice_stock_balances" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "ledger_scope" varchar(32) NOT NULL,
        "branch_id" uuid,
        "item_code" varchar(128) NOT NULL,
        "item_name" varchar(255) NOT NULL,
        "unit" varchar(50) NOT NULL DEFAULT 'Cái',
        "qty_on_hand" numeric(18,3) NOT NULL DEFAULT 0,
        "inventory_value" numeric(18,2) NOT NULL DEFAULT 0,
        "avg_cost" numeric(18,2) NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_garage_invoice_stock_balances_scope_branch_item"
         ON "garage_invoice_stock_balances" ("ledger_scope", "branch_id", "item_code")
         WHERE "branch_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_garage_invoice_stock_balances_scope_nobranch_item"
         ON "garage_invoice_stock_balances" ("ledger_scope", "item_code")
         WHERE "branch_id" IS NULL`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "garage_invoice_stock_transactions" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "ledger_scope" varchar(32) NOT NULL,
        "branch_id" uuid,
        "item_code" varchar(128) NOT NULL,
        "transaction_type" varchar(40) NOT NULL,
        "document_type" varchar(64) NOT NULL,
        "document_id" uuid NOT NULL,
        "qty_in" numeric(18,3) NOT NULL DEFAULT 0,
        "qty_out" numeric(18,3) NOT NULL DEFAULT 0,
        "unit_cost" numeric(18,2) NOT NULL DEFAULT 0,
        "transaction_date" timestamptz NOT NULL,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "ix_garage_invoice_stock_transactions_document"
         ON "garage_invoice_stock_transactions" ("document_type", "document_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "ix_garage_invoice_stock_transactions_item"
         ON "garage_invoice_stock_transactions" ("ledger_scope", "branch_id", "item_code", "transaction_date")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "garage_invoice_stock_cost_layers" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "ledger_scope" varchar(32) NOT NULL,
        "branch_id" uuid,
        "item_code" varchar(128) NOT NULL,
        "qty_remaining" numeric(18,3) NOT NULL,
        "unit_cost" numeric(18,2) NOT NULL,
        "received_at" timestamptz NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "ix_garage_invoice_stock_cost_layers_fifo"
         ON "garage_invoice_stock_cost_layers" ("ledger_scope", "branch_id", "item_code", "received_at")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "invoice_item_links_garage" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "invoice_id" uuid NOT NULL,
        "invoice_item_id" uuid NOT NULL,
        "direction" varchar(8) NOT NULL,
        "item_code" varchar(128),
        "qty" numeric(18,3) NOT NULL DEFAULT 0,
        "unit_cost" numeric(18,2) NOT NULL DEFAULT 0,
        "status" varchar(16) NOT NULL DEFAULT 'PENDING',
        "matched_by" varchar(8),
        "posting_id" uuid,
        "note" text,
        "updated_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_invoice_item_links_garage_item"
         ON "invoice_item_links_garage" ("invoice_item_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "ix_invoice_item_links_garage_invoice"
         ON "invoice_item_links_garage" ("invoice_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "ix_invoice_item_links_garage_status"
         ON "invoice_item_links_garage" ("status")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "item_invoice_aliases_garage" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "item_code" varchar(128) NOT NULL,
        "alias_normalized" varchar(500) NOT NULL,
        "unit" varchar(50),
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_item_invoice_aliases_garage_alias_unit"
         ON "item_invoice_aliases_garage" ("alias_normalized", COALESCE("unit", ''))
         WHERE "is_deleted" = false`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "ix_item_invoice_aliases_garage_alias"
         ON "item_invoice_aliases_garage" ("alias_normalized")`,
    );

    for (const [source, action] of this.grants) {
      await queryRunner.query(
        `
        INSERT INTO "rbac_permissions" (
          "id", "role_id", "resource", "action", "conditions", "created_at", "updated_at"
        )
        SELECT uuid_generate_v4(), p."role_id", CAST($2 AS varchar), p."action", p."conditions", now(), now()
        FROM "rbac_permissions" p
        WHERE p."resource" = CAST($1 AS varchar)
          AND p."action" = CAST($3 AS varchar)
          AND NOT EXISTS (
            SELECT 1 FROM "rbac_permissions" t
            WHERE t."role_id" = p."role_id"
              AND t."resource" = CAST($2 AS varchar)
              AND t."action" = p."action"
          )
        `,
        [source, this.resource, action],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "rbac_permissions" WHERE "resource" = CAST($1 AS varchar)`,
      [this.resource],
    );
    for (const table of [
      'item_invoice_aliases_garage',
      'invoice_item_links_garage',
      'garage_invoice_stock_cost_layers',
      'garage_invoice_stock_transactions',
      'garage_invoice_stock_balances',
    ]) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`);
    }
  }
}
