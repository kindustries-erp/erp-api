import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tài khoản ngân hàng nhận lương của nhân viên (mỗi người một tài khoản): ngân hàng trỏ danh mục
 * `banks_management` (xóa ngân hàng thì để trống), số tài khoản, tên chủ tài khoản, chi nhánh ngân hàng.
 * Chỉ thêm cột nullable nên code cũ vẫn chạy được trên DB đã migrate.
 */
export class EmployeesManagementBankAccount20261201120000 implements MigrationInterface {
  name = 'EmployeesManagementBankAccount20261201120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "bank_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "bank_account_number" varchar(50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "bank_account_name" varchar(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "bank_branch" varchar(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "employees_management" ADD CONSTRAINT "FK_employees_management_bank_id" FOREIGN KEY ("bank_id") REFERENCES "banks_management"("id") ON DELETE SET NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "employees_management" DROP CONSTRAINT IF EXISTS "FK_employees_management_bank_id"`,
    );
    for (const column of [
      'bank_branch',
      'bank_account_name',
      'bank_account_number',
      'bank_id',
    ]) {
      await queryRunner.query(
        `ALTER TABLE "employees_management" DROP COLUMN IF EXISTS "${column}"`,
      );
    }
  }
}
