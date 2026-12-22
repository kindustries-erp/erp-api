import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `garage_customers.phone` cho phép NULL: khách nhập từ file đối tác KGara có thể thiếu SĐT hoặc SĐT sai định dạng.
 * Giữ nguyên CHECK `^84[0-9]{9}$` và unique index một phần (NULL không vi phạm cả hai).
 * `down` từ chối nếu còn khách chưa có SĐT (không tự xóa hay bịa SĐT).
 */
export class AllowGarageCustomersNullPhone20261218120000 implements MigrationInterface {
  name = 'AllowGarageCustomersNullPhone20261218120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "garage_customers" ALTER COLUMN "phone" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const rows = (await queryRunner.query(
      `SELECT count(*)::int AS "count" FROM "garage_customers" WHERE "phone" IS NULL`,
    )) as Array<{ count: number }>;
    const missing = Number(rows[0]?.count ?? 0);
    if (missing > 0) {
      throw new Error(
        `Còn ${missing} khách garage chưa có SĐT: bổ sung SĐT trước khi đặt lại NOT NULL`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "garage_customers" ALTER COLUMN "phone" SET NOT NULL`,
    );
  }
}
