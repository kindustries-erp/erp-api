import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hình thức làm việc của nhân viên (Học việc / Thử việc / Chính thức), lưu mã theo danh mục cố định
 * trong code (`employee-org.catalog.ts`). Cột `department` giữ kiểu varchar, từ nay lưu mã phòng ban.
 */
export class EmployeesManagementEmploymentType20261201140000 implements MigrationInterface {
  name = 'EmployeesManagementEmploymentType20261201140000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "employment_type" varchar(20)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "employees_management" DROP COLUMN IF EXISTS "employment_type"`,
    );
  }
}
