import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thêm vào `items_garage`:
 * - `item_group`: mã nhóm sản phẩm (vd `DV-SCC`, `VT-PT`, `VTTH-SCC`). Tách khỏi `item_type`
 *   vì `item_type` là loại hàng cố định (VF/PT/VT/DV/...) dùng làm tiền tố mã và phân biệt dịch vụ.
 * - `raw_data`: dữ liệu gốc khi nạp danh mục (mã bị gộp, giá nhập/bán, hãng xe, ghi chú). Null khi không có.
 */
export class AddItemsGarageGroupRawData20261203150000 implements MigrationInterface {
  name = 'AddItemsGarageGroupRawData20261203150000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "items_garage"
        ADD COLUMN IF NOT EXISTS "item_group" character varying(32),
        ADD COLUMN IF NOT EXISTS "raw_data" jsonb
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_items_garage_item_group" ON "items_garage" ("item_group")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_items_garage_item_group"`,
    );
    await queryRunner.query(`
      ALTER TABLE "items_garage"
        DROP COLUMN IF EXISTS "raw_data",
        DROP COLUMN IF EXISTS "item_group"
    `);
  }
}
