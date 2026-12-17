import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Nhân viên làm được ở nhiều chi nhánh: thay cột đơn `branch_id` (FK) bằng mảng `branch_ids uuid[]`
 * (cùng kiểu với hóa đơn, `20261023100000`). Dữ liệu cũ chuyển sang mảng một phần tử, có GIN index
 * cho lọc `= ANY` / `&&`. Cột mảng không có FK: API tự kiểm chi nhánh tồn tại khi ghi.
 * `down()` lấy chi nhánh đầu tiên của mảng làm lại `branch_id` và dựng lại FK.
 */
export class EmployeesManagementBranchIds20261201100000 implements MigrationInterface {
  name = 'EmployeesManagementBranchIds20261201100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "branch_ids" uuid[] NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `UPDATE "employees_management" SET "branch_ids" = ARRAY["branch_id"] WHERE "branch_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_employees_management_branch_ids" ON "employees_management" USING GIN ("branch_ids")`,
    );
    await queryRunner.query(
      `ALTER TABLE "employees_management" DROP CONSTRAINT IF EXISTS "FK_employees_management_branch_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "employees_management" DROP COLUMN IF EXISTS "branch_id"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "employees_management" ADD COLUMN IF NOT EXISTS "branch_id" uuid`,
    );
    await queryRunner.query(
      `UPDATE "employees_management" SET "branch_id" = "branch_ids"[1] WHERE cardinality("branch_ids") > 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "employees_management" ADD CONSTRAINT "FK_employees_management_branch_id" FOREIGN KEY ("branch_id") REFERENCES "branches_management"("id") ON DELETE NO ACTION`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_employees_management_branch_ids"`,
    );
    await queryRunner.query(
      `ALTER TABLE "employees_management" DROP COLUMN IF EXISTS "branch_ids"`,
    );
  }
}
