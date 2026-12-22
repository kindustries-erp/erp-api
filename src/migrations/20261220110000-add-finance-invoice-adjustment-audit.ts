import { MigrationInterface, QueryRunner } from 'typeorm';

/** Hóa đơn điều chỉnh đang được ghép vào nhiều hóa đơn gốc; chạy tay trước khi migrate để kiểm dữ liệu. */
export const DUPLICATE_ADJUSTING_SQL = `
SELECT "adjusting_invoice_id", count(*)::int AS "links"
  FROM "finance_invoice_adjustments"
 GROUP BY "adjusting_invoice_id" HAVING count(*) > 1`;

/**
 * Theo dõi việc ghép hóa đơn điều chỉnh vào hóa đơn gốc: ai ghép, ghép theo căn cứ nào, bỏ ghép khi nào và
 * vì sao. Mỗi hóa đơn điều chỉnh chỉ có một lần ghép còn hiệu lực. Dòng cũ từ V1 giữ nguyên số liệu.
 */
export class AddFinanceInvoiceAdjustmentAudit20261220110000 implements MigrationInterface {
  name = 'AddFinanceInvoiceAdjustmentAudit20261220110000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "finance_invoice_adjustments"
         ADD COLUMN IF NOT EXISTS "is_deleted" boolean NOT NULL DEFAULT false,
         ADD COLUMN IF NOT EXISTS "match_basis" varchar(20),
         ADD COLUMN IF NOT EXISTS "actor_id" uuid,
         ADD COLUMN IF NOT EXISTS "deleted_at" timestamptz,
         ADD COLUMN IF NOT EXISTS "deleted_by" uuid,
         ADD COLUMN IF NOT EXISTS "delete_reason" varchar(500)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_finance_invoice_adjustments_adjusting_active"
         ON "finance_invoice_adjustments" ("adjusting_invoice_id") WHERE "is_deleted" = false`,
    );
  }

  /** Bỏ cột `is_deleted` sẽ làm các lần đã bỏ ghép có hiệu lực trở lại, nên phải dọn chúng trước. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ cancelled }] = (await queryRunner.query(
      `SELECT count(*)::int AS "cancelled" FROM "finance_invoice_adjustments" WHERE "is_deleted" = true`,
    )) as { cancelled: number }[];
    if (cancelled > 0) {
      throw new Error(
        `Còn ${cancelled} dòng đã bỏ ghép trong finance_invoice_adjustments, hãy xóa trước khi hoàn tác migration`,
      );
    }
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_finance_invoice_adjustments_adjusting_active"`,
    );
    await queryRunner.query(
      `ALTER TABLE "finance_invoice_adjustments"
         DROP COLUMN IF EXISTS "delete_reason",
         DROP COLUMN IF EXISTS "deleted_by",
         DROP COLUMN IF EXISTS "deleted_at",
         DROP COLUMN IF EXISTS "actor_id",
         DROP COLUMN IF EXISTS "match_basis",
         DROP COLUMN IF EXISTS "is_deleted"`,
    );
  }
}
