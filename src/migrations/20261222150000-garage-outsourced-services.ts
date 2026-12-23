import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Đánh dấu dịch vụ gia công ngoài (GCN): `items_garage.is_outsourced` (mặc định của mã hàng) và
 * `case_lines_garage.is_outsourced` (theo từng dòng phiếu; tiền GCN là giá vốn của dòng).
 * Bật sẵn cho các mã dịch vụ đang ở nhóm `GCN-TN`.
 */
export class GarageOutsourcedServices20261222150000 implements MigrationInterface {
  name = 'GarageOutsourcedServices20261222150000';

  public async up(q: QueryRunner): Promise<void> {
    for (const table of ['items_garage', 'case_lines_garage'])
      await q.query(
        `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "is_outsourced" boolean NOT NULL DEFAULT false`,
      );
    await q.query(`
      UPDATE "items_garage"
         SET "is_outsourced" = true
       WHERE "item_group" = 'GCN-TN' AND "item_type" = 'DV' AND "is_outsourced" = false
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of ['case_lines_garage', 'items_garage'])
      await q.query(
        `ALTER TABLE "${table}" DROP COLUMN IF EXISTS "is_outsourced"`,
      );
  }
}
