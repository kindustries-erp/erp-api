import { MigrationInterface, QueryRunner } from 'typeorm';

const LINKS = 'invoice_item_links_garage';
const ITEMS = 'items_garage';

/**
 * Hóa đơn thay thế khớp với xuất kho phiếu dịch vụ (KINDU-6215).
 * `invoice_item_links_garage.invoice_item_code`: mã món ghi trên hóa đơn, kho hóa đơn ghi theo mã này (null thì
 * theo `item_code`). `offset_issued_qty`: phần bù rơi vào hàng đã xuất khỏi ngăn không hóa đơn, không chuyển ngăn.
 * `items_garage.is_invoice_only`: món chỉ có trên hóa đơn, không vào kho thật. Chỉ thêm cột, không ghi dữ liệu.
 */
export class AddInvoiceOnlyItemAndIssuedOffset20261224200000 implements MigrationInterface {
  name = 'AddInvoiceOnlyItemAndIssuedOffset20261224200000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "${LINKS}"
        ADD COLUMN IF NOT EXISTS "invoice_item_code" varchar(128),
        ADD COLUMN IF NOT EXISTS "offset_issued_qty" numeric(18,3)
    `);
    await q.query(`
      ALTER TABLE "${ITEMS}"
        ADD COLUMN IF NOT EXISTS "is_invoice_only" boolean NOT NULL DEFAULT false
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "${ITEMS}" DROP COLUMN IF EXISTS "is_invoice_only"`,
    );
    await q.query(`
      ALTER TABLE "${LINKS}"
        DROP COLUMN IF EXISTS "offset_issued_qty",
        DROP COLUMN IF EXISTS "invoice_item_code"
    `);
  }
}
