import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phiếu chi Garage gắn được với đơn mua Garage (`procurement_order_id`) để lập phiếu chi từ đơn mua
 * và tính trạng thái thanh toán của đơn. Phiếu cũ để trống.
 */
export class AddProcurementOrderToCashflowVoucherGarage20261223171000 implements MigrationInterface {
  name = 'AddProcurementOrderToCashflowVoucherGarage20261223171000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        ADD COLUMN IF NOT EXISTS "procurement_order_id" uuid NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        DROP CONSTRAINT IF EXISTS "FK_cashflow_vouchers_garage_procurement_order"
    `);
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        ADD CONSTRAINT "FK_cashflow_vouchers_garage_procurement_order"
        FOREIGN KEY ("procurement_order_id") REFERENCES "proc_orders_garage"("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_cashflow_vouchers_garage_procurement_order"
        ON "cashflow_vouchers_garage" ("procurement_order_id")
        WHERE "procurement_order_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_cashflow_vouchers_garage_procurement_order"`,
    );
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        DROP CONSTRAINT IF EXISTS "FK_cashflow_vouchers_garage_procurement_order"
    `);
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage" DROP COLUMN IF EXISTS "procurement_order_id"
    `);
  }
}
