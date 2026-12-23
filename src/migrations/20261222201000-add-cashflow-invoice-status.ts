import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Trạng thái hóa đơn của dòng tiền V2, thay dần cho `has_invoice` (giữ cột cũ đồng bộ để tương thích):
 * `HAS` có hóa đơn (Y=1), `NONE` chốt không có (Y=0), `PENDING` chưa có nhưng sẽ có (Y=1, ghi trả trước),
 * `NULL` chưa khai (Y theo Loại sổ của TK tiền).
 *
 * Backfill: `has_invoice` true → HAS, false → NONE; dòng đã cấn hết với hóa đơn (sổ cấn trừ V2) → HAS.
 */
export class AddCashflowInvoiceStatus20261222201000 implements MigrationInterface {
  name = 'AddCashflowInvoiceStatus20261222201000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_management"
        ADD COLUMN IF NOT EXISTS "invoice_status" varchar(10)
    `);
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_management"
        DROP CONSTRAINT IF EXISTS "CHK_cashflow_vouchers_management_invoice_status"
    `);
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_management"
        ADD CONSTRAINT "CHK_cashflow_vouchers_management_invoice_status"
        CHECK ("invoice_status" IS NULL OR "invoice_status" IN ('HAS', 'NONE', 'PENDING'))
    `);
    await queryRunner.query(`
      UPDATE "cashflow_vouchers_management"
         SET "invoice_status" = CASE WHEN "has_invoice" THEN 'HAS' ELSE 'NONE' END
       WHERE "invoice_status" IS NULL AND "has_invoice" IS NOT NULL
    `);
    await queryRunner.query(`
      UPDATE "cashflow_vouchers_management" v
         SET "invoice_status" = 'HAS'
        FROM (SELECT a."source_id", SUM(a."amount") AS netted
                FROM "finance_netoff_allocations" a
               WHERE a."source_type" = 'CASHFLOW' AND a."target_type" = 'INVOICE'
                 AND a."reversed_at" IS NULL AND a."reversal_of_id" IS NULL
               GROUP BY a."source_id") n
       WHERE n."source_id" = v."id"
         AND v."amount" > 0
         AND n.netted >= v."amount" - 0.005
         AND v."invoice_status" IS DISTINCT FROM 'HAS'
         AND v."has_invoice" IS DISTINCT FROM false
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_management"
        DROP CONSTRAINT IF EXISTS "CHK_cashflow_vouchers_management_invoice_status"
    `);
    await queryRunner.query(
      `ALTER TABLE "cashflow_vouchers_management" DROP COLUMN IF EXISTS "invoice_status"`,
    );
  }
}
