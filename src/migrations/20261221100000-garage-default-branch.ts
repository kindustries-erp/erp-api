import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Chi nhánh mặc định của garage chọn trên màn hình thay cho biến môi trường.
 * `up` đánh dấu sẵn chi nhánh mà garage đang dùng (mã theo `GARAGE_DEFAULT_BRANCH_CODE`, trống là `PQ`) nên
 * hành vi không đổi sau khi chạy. Hệ thống không có chi nhánh đó thì không đánh dấu gì.
 */
export class GarageDefaultBranch20261221100000 implements MigrationInterface {
  name = 'GarageDefaultBranch20261221100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "branches_management" ADD COLUMN "is_garage_default" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_branches_management_garage_default"
         ON "branches_management" ("is_garage_default")
         WHERE "is_garage_default" = true AND "is_deleted" = false`,
    );
    await queryRunner.query(
      `UPDATE "branches_management" SET "is_garage_default" = true
        WHERE "code" = $1 AND "is_active" = true AND "is_deleted" = false`,
      [process.env.GARAGE_DEFAULT_BRANCH_CODE?.trim() || 'PQ'],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "UQ_branches_management_garage_default"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches_management" DROP COLUMN "is_garage_default"`,
    );
  }
}
