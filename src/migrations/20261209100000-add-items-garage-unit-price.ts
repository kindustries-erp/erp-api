import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thêm `items_garage.unit_price`: đơn giá bán của mã hàng/dịch vụ, dùng để điền sẵn đơn giá dòng báo giá.
 * Lấy giá bán đã nạp từ file (`raw_data.salePrice`) sang cho các mã chưa có đơn giá. Giá nhập vẫn ở `raw_data`.
 */
export class AddItemsGarageUnitPrice20261209100000 implements MigrationInterface {
  name = 'AddItemsGarageUnitPrice20261209100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "items_garage"
        ADD COLUMN IF NOT EXISTS "unit_price" numeric(18,2)
    `);
    await queryRunner.query(`
      UPDATE "items_garage"
         SET "unit_price" = ROUND(("raw_data"->>'salePrice')::numeric, 2)
       WHERE "unit_price" IS NULL
         AND jsonb_typeof("raw_data"->'salePrice') = 'number'
         AND ("raw_data"->>'salePrice')::numeric >= 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "items_garage" DROP COLUMN IF EXISTS "unit_price"`,
    );
  }
}
