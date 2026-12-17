import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bảng hóa đơn riêng của V2: `finance_invoices`, `finance_invoice_items`, `finance_invoice_adjustments`.
 * Cấu trúc cột sao từ bảng V1 tương ứng (`LIKE ... INCLUDING DEFAULTS`, giữ NOT NULL và CHECK),
 * khóa chính, FK và index đặt tên rõ ràng. Bắt đầu trống: dữ liệu V1 chuyển sang bằng script migrate sau.
 * `sync_id` không có FK vì bảng đích `erp_einvoice_syncs` thuộc V1.
 */
export class CreateFinanceInvoiceTables20261216100000 implements MigrationInterface {
  name = 'CreateFinanceInvoiceTables20261216100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "finance_invoices"
         (LIKE "erp_invoices" INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`,
    );
    await queryRunner.query(
      `ALTER TABLE "finance_invoices"
         ADD CONSTRAINT "PK_finance_invoices" PRIMARY KEY ("id"),
         ADD CONSTRAINT "FK_finance_invoices_category"
           FOREIGN KEY ("category_id") REFERENCES "categories_management"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_finance_invoices_direction" ON "finance_invoices" ("direction")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_finance_invoices_pdf_source" ON "finance_invoices" ("pdf_source")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_finance_invoices_provider_code" ON "finance_invoices" ("provider_code")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_finance_invoices_branch_ids" ON "finance_invoices" USING gin ("branch_ids")`,
    );

    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "finance_invoice_items"
         (LIKE "erp_invoice_items" INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`,
    );
    await queryRunner.query(
      `ALTER TABLE "finance_invoice_items"
         ADD CONSTRAINT "PK_finance_invoice_items" PRIMARY KEY ("id"),
         ADD CONSTRAINT "FK_finance_invoice_items_invoice"
           FOREIGN KEY ("invoice_id") REFERENCES "finance_invoices"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_finance_invoice_items_invoice" ON "finance_invoice_items" ("invoice_id")`,
    );

    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "finance_invoice_adjustments"
         (LIKE "erp_invoice_adjustment_netoff" INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`,
    );
    await queryRunner.query(
      `ALTER TABLE "finance_invoice_adjustments"
         ADD CONSTRAINT "PK_finance_invoice_adjustments" PRIMARY KEY ("id"),
         ADD CONSTRAINT "FK_finance_invoice_adjustments_original"
           FOREIGN KEY ("original_invoice_id") REFERENCES "finance_invoices"("id") ON DELETE CASCADE,
         ADD CONSTRAINT "FK_finance_invoice_adjustments_adjusting"
           FOREIGN KEY ("adjusting_invoice_id") REFERENCES "finance_invoices"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_finance_invoice_adjustments_original" ON "finance_invoice_adjustments" ("original_invoice_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "finance_invoice_adjustments"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "finance_invoice_items"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "finance_invoices"`);
  }
}
