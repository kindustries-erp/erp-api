import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Số chi nhánh (`branch_no`, đúng 2 chữ số) là phần giữa mã TK con `<gốc><XX><Y>`, nên bắt buộc.
 * CHECK tạo dạng `NOT VALID`: dòng ghi mới hoặc sửa phải có số; chi nhánh cũ còn thiếu số không
 * chặn deploy, chỉ được liệt kê trong log (không tự đặt số). Đủ số thì validate luôn.
 * Chi nhánh đã xóa mềm được phép để trống (CHECK chỉ áp cho bản ghi chưa xóa).
 */
export class RequireBranchNo20261222231000 implements MigrationInterface {
  name = 'RequireBranchNo20261222231000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const missing: { code: string }[] = await queryRunner.query(`
      SELECT "code" FROM "branches_management"
       WHERE "is_deleted" = false AND ("branch_no" IS NULL OR "branch_no" !~ '^[0-9]{2}$')
       ORDER BY "code"
    `);
    await queryRunner.query(`
      ALTER TABLE "branches_management"
        DROP CONSTRAINT IF EXISTS "CHK_branches_management_branch_no_required"
    `);
    await queryRunner.query(`
      ALTER TABLE "branches_management"
        ADD CONSTRAINT "CHK_branches_management_branch_no_required"
        CHECK ("is_deleted" = true OR ("branch_no" IS NOT NULL AND "branch_no" ~ '^[0-9]{2}$')) NOT VALID
    `);
    if (missing.length) {
      console.warn(
        `[RequireBranchNo] Chi nhánh chưa có số 2 chữ số: ${missing
          .map((b) => b.code)
          .join(
            ', ',
          )}. Đặt số ở Danh mục chi nhánh; khi sửa chi nhánh sẽ bắt buộc nhập.`,
      );
      return;
    }
    await queryRunner.query(`
      ALTER TABLE "branches_management"
        VALIDATE CONSTRAINT "CHK_branches_management_branch_no_required"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "branches_management"
        DROP CONSTRAINT IF EXISTS "CHK_branches_management_branch_no_required"
    `);
  }
}
