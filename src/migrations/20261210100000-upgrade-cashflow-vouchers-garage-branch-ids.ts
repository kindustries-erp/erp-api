import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Nâng `cashflow_vouchers_garage` theo lõi `cashflow-vouchers-core`:
 * - `branch_ids uuid[]`: phiếu thuộc nhiều chi nhánh; backfill từ `branch_id`.
 * - `partner_id uuid`: đối tác chuẩn (tùy chọn, chưa backfill).
 * - `cashflow_management_id uuid`: link tới dòng sao kê/sổ quỹ V2 (FK thêm ở migration tạo bảng management).
 */
export class UpgradeCashflowVouchersGarageBranchIds20261210100000 implements MigrationInterface {
  name = 'UpgradeCashflowVouchersGarageBranchIds20261210100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        ADD COLUMN IF NOT EXISTS "branch_ids" uuid[] NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS "partner_id" uuid,
        ADD COLUMN IF NOT EXISTS "cashflow_management_id" uuid
    `);
    await queryRunner.query(`
      UPDATE "cashflow_vouchers_garage"
         SET "branch_ids" = ARRAY["branch_id"]
       WHERE "branch_id" IS NOT NULL
         AND cardinality("branch_ids") = 0
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_cashflow_vouchers_garage_branch_ids"
        ON "cashflow_vouchers_garage" USING GIN ("branch_ids")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_3b5b860b485c0bb27a63e604b1"
        ON "cashflow_vouchers_garage" ("partner_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_d406a0a561f8412593a4166786"
        ON "cashflow_vouchers_garage" ("cashflow_management_id")
    `);
    // Đối tác chuẩn V2: module business-partners-management (entity ở business-partners-core).
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        ADD CONSTRAINT "FK_cashflow_vouchers_garage_partner_id"
        FOREIGN KEY ("partner_id") REFERENCES "erp_business_partners"("id") ON DELETE SET NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cashflow_vouchers_garage" DROP CONSTRAINT IF EXISTS "FK_cashflow_vouchers_garage_partner_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_d406a0a561f8412593a4166786"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_3b5b860b485c0bb27a63e604b1"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_cashflow_vouchers_garage_branch_ids"`,
    );
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        DROP COLUMN IF EXISTS "cashflow_management_id",
        DROP COLUMN IF EXISTS "partner_id",
        DROP COLUMN IF EXISTS "branch_ids"
    `);
  }
}
