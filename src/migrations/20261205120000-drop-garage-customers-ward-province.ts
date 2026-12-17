import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bỏ `ward`, `province` của `garage_customers`: địa chỉ chỉ lưu một ô text `address`.
 * Hai cột này từng được thêm bởi bản đầu của migration 20261205110000 (đã chạy trên DB dev).
 * DB chưa có hai cột thì không làm gì.
 */
export class DropGarageCustomersWardProvince20261205120000 implements MigrationInterface {
  name = 'DropGarageCustomersWardProvince20261205120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "garage_customers"
        DROP COLUMN IF EXISTS "ward",
        DROP COLUMN IF EXISTS "province"
    `);
  }

  public async down(): Promise<void> {
    // Không khôi phục: hai cột đã bị loại khỏi thiết kế.
  }
}
