import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Đơn mua Garage gắn được với hóa đơn mua vào (`supplier_invoice_id`): hạch toán hóa đơn biết phần
 * nào đã ghi chi phí lúc xác nhận nhận hàng để không ghi trùng. Đơn cũ để trống;
 * `supplier_invoice_no` dạng chữ giữ nguyên.
 */
export class AddSupplierInvoiceToProcurementOrderGarage20261223180000 implements MigrationInterface {
  name = 'AddSupplierInvoiceToProcurementOrderGarage20261223180000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "proc_orders_garage"
        ADD COLUMN IF NOT EXISTS "supplier_invoice_id" uuid NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "proc_orders_garage"
        DROP CONSTRAINT IF EXISTS "FK_proc_orders_garage_supplier_invoice"
    `);
    await queryRunner.query(`
      ALTER TABLE "proc_orders_garage"
        ADD CONSTRAINT "FK_proc_orders_garage_supplier_invoice"
        FOREIGN KEY ("supplier_invoice_id") REFERENCES "finance_invoices"("id") ON DELETE SET NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_proc_orders_garage_supplier_invoice"
        ON "proc_orders_garage" ("supplier_invoice_id")
        WHERE "supplier_invoice_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_proc_orders_garage_supplier_invoice"`,
    );
    await queryRunner.query(`
      ALTER TABLE "proc_orders_garage"
        DROP CONSTRAINT IF EXISTS "FK_proc_orders_garage_supplier_invoice"
    `);
    await queryRunner.query(`
      ALTER TABLE "proc_orders_garage" DROP COLUMN IF EXISTS "supplier_invoice_id"
    `);
  }
}
