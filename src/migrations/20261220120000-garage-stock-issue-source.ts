import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phiếu xuất kho garage ghi nhận chứng từ nguồn (phiếu dịch vụ). Mỗi nguồn chỉ có một phiếu xuất còn hiệu
 * lực: phiếu đã hủy hoặc đã xóa mềm không tính, nên hủy rồi tạo lại phiếu cho cùng nguồn vẫn được.
 * Phiếu tạo tay để trống cả hai cột.
 */
export class GarageStockIssueSource20261220120000 implements MigrationInterface {
  name = 'GarageStockIssueSource20261220120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "garage_stock_issues"
         ADD COLUMN IF NOT EXISTS "source_type" varchar(32),
         ADD COLUMN IF NOT EXISTS "source_id" uuid`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_garage_stock_issues_source"
         ON "garage_stock_issues" ("source_type", "source_id")
         WHERE "is_deleted" = false AND "status" <> 'CANCELLED' AND "source_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "ux_garage_stock_issues_source"`,
    );
    await queryRunner.query(
      `ALTER TABLE "garage_stock_issues"
         DROP COLUMN IF EXISTS "source_id",
         DROP COLUMN IF EXISTS "source_type"`,
    );
  }
}
