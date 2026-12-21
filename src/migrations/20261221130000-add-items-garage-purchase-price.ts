import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thêm `items_garage.purchase_price`: giá mua (giá nhập) của mã hàng, dùng làm giá vốn dòng báo giá.
 * Lấy giá nhập đã nạp từ file (`raw_data.purchasePrice`) sang cho các mã chưa có giá mua.
 */
export class AddItemsGaragePurchasePrice20261221130000 implements MigrationInterface {
  name = 'AddItemsGaragePurchasePrice20261221130000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "items_garage"
        ADD COLUMN IF NOT EXISTS "purchase_price" numeric(18,2)
    `);
    await queryRunner.query(`
      UPDATE "items_garage"
         SET "purchase_price" = ROUND(("raw_data"->>'purchasePrice')::numeric, 2)
       WHERE "purchase_price" IS NULL
         AND jsonb_typeof("raw_data"->'purchasePrice') = 'number'
         AND ("raw_data"->>'purchasePrice')::numeric >= 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "items_garage" DROP COLUMN IF EXISTS "purchase_price"`,
    );
  }
}
