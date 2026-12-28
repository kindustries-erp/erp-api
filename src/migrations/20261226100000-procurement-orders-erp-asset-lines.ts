import { MigrationInterface, QueryRunner } from 'typeorm';

const ORDERS = 'proc_orders_erp';
const LINES = 'proc_order_lines_erp';
const ACCEPTANCES = 'proc_order_acceptances_erp';
const LINE_TYPE_CHECK = 'CHK_proc_order_lines_erp_type';

/**
 * Đơn mua chung nhận thêm chi nhánh, hóa đơn mua và hai loại dòng tài sản (KINDU-6384):
 * `ASSET` (tài sản cố định hoặc công cụ dụng cụ, phân biệt bằng `asset_class`) và `ASSET_COST`
 * (vận chuyển, lắp đặt, cộng vào giá gốc). Mỗi lần xác nhận nhận ghi rõ chờ hóa đơn hay không có hóa đơn.
 */
export class ProcurementOrdersErpAssetLines20261226100000 implements MigrationInterface {
  name = 'ProcurementOrdersErpAssetLines20261226100000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "${ORDERS}"
        ADD COLUMN IF NOT EXISTS "branch_id" uuid,
        ADD COLUMN IF NOT EXISTS "branch_name" varchar(255),
        ADD COLUMN IF NOT EXISTS "payment_status" varchar(50) NOT NULL DEFAULT 'UNPAID',
        ADD COLUMN IF NOT EXISTS "supplier_invoice_no" varchar(100),
        ADD COLUMN IF NOT EXISTS "supplier_invoice_id" uuid
    `);
    await q.query(`
      ALTER TABLE "${ORDERS}" ADD CONSTRAINT "FK_${ORDERS}_supplier_invoice"
        FOREIGN KEY ("supplier_invoice_id") REFERENCES "finance_invoices" ("id") ON DELETE SET NULL
    `);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_${ORDERS}_branch" ON "${ORDERS}" ("branch_id")`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_${ORDERS}_supplier_invoice" ON "${ORDERS}" ("supplier_invoice_id")`,
    );
    await q.query(`
      ALTER TABLE "${LINES}"
        ADD COLUMN IF NOT EXISTS "asset_class" varchar(16),
        ADD COLUMN IF NOT EXISTS "asset_category_id" uuid
    `);
    await this.setLineTypes(q, ['GOODS', 'SERVICE', 'ASSET', 'ASSET_COST']);
    await q.query(`
      ALTER TABLE "${LINES}" ADD CONSTRAINT "CHK_${LINES}_asset_class" CHECK (
        ("line_type" = 'ASSET' AND "asset_class" IS NOT NULL AND "asset_class" IN ('FIXED_ASSET', 'TOOL'))
        OR ("line_type" <> 'ASSET' AND "asset_class" IS NULL AND "asset_category_id" IS NULL)
      )
    `);
    await q.query(`
      ALTER TABLE "${ACCEPTANCES}"
        ADD COLUMN IF NOT EXISTS "invoice_status" varchar(8) NOT NULL DEFAULT 'PENDING'
    `);
    await q.query(`
      ALTER TABLE "${ACCEPTANCES}" ADD CONSTRAINT "CHK_${ACCEPTANCES}_invoice_status"
        CHECK ("invoice_status" IN ('PENDING', 'NONE'))
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    const [{ count }] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${LINES}" WHERE "line_type" IN ('ASSET', 'ASSET_COST')`,
    )) as [{ count: number }];
    if (count > 0) {
      throw new Error(
        `${LINES} còn ${count} dòng tài sản, không thu hẹp loại dòng được`,
      );
    }
    await q.query(`
      ALTER TABLE "${ACCEPTANCES}"
        DROP CONSTRAINT IF EXISTS "CHK_${ACCEPTANCES}_invoice_status",
        DROP COLUMN IF EXISTS "invoice_status"
    `);
    await q.query(
      `ALTER TABLE "${LINES}" DROP CONSTRAINT IF EXISTS "CHK_${LINES}_asset_class"`,
    );
    await this.setLineTypes(q, ['GOODS', 'SERVICE']);
    await q.query(`
      ALTER TABLE "${LINES}"
        DROP COLUMN IF EXISTS "asset_category_id",
        DROP COLUMN IF EXISTS "asset_class"
    `);
    await q.query(`
      ALTER TABLE "${ORDERS}"
        DROP COLUMN IF EXISTS "supplier_invoice_id",
        DROP COLUMN IF EXISTS "supplier_invoice_no",
        DROP COLUMN IF EXISTS "payment_status",
        DROP COLUMN IF EXISTS "branch_name",
        DROP COLUMN IF EXISTS "branch_id"
    `);
  }

  private async setLineTypes(q: QueryRunner, types: string[]): Promise<void> {
    await q.query(
      `ALTER TABLE "${LINES}" DROP CONSTRAINT IF EXISTS "${LINE_TYPE_CHECK}"`,
    );
    await q.query(
      `ALTER TABLE "${LINES}" ADD CONSTRAINT "${LINE_TYPE_CHECK}" CHECK ("line_type" IN (${types
        .map((type) => `'${type}'`)
        .join(', ')}))`,
    );
  }
}
