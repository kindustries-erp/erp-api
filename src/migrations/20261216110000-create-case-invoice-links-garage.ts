import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Liên kết vụ việc garage ↔ hóa đơn của V2: `case_invoice_links_garage`.
 * Thay `kgara_case_linked_invoice` (bảng V1, FK sang `kgara_cases` và id hóa đơn V1). `case_id` dùng chung id với
 * `kgara_cases` nên trỏ thẳng `cases_garage`; `invoice_id` trỏ `finance_invoices`. Bắt đầu trống: liên kết cũ
 * chỉ còn ở V1 (hóa đơn V2 chưa có dữ liệu V1 để nối). Gỡ liên kết là xóa cứng, giống V1.
 */
export class CreateCaseInvoiceLinksGarage20261216110000 implements MigrationInterface {
  name = 'CreateCaseInvoiceLinksGarage20261216110000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "case_invoice_links_garage" (
         "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
         "case_id" uuid NOT NULL,
         "invoice_id" uuid NOT NULL,
         "link_type" character varying(10) NOT NULL DEFAULT 'OUT',
         "note" character varying,
         "created_by" uuid,
         "created_at" timestamptz NOT NULL DEFAULT now(),
         "updated_at" timestamptz NOT NULL DEFAULT now(),
         CONSTRAINT "PK_case_invoice_links_garage" PRIMARY KEY ("id"),
         CONSTRAINT "CHK_case_invoice_links_garage_type" CHECK ("link_type" IN ('IN', 'OUT')),
         CONSTRAINT "UQ_case_invoice_links_garage_case_invoice" UNIQUE ("case_id", "invoice_id"),
         CONSTRAINT "FK_case_invoice_links_garage_case"
           FOREIGN KEY ("case_id") REFERENCES "cases_garage"("id") ON DELETE CASCADE,
         CONSTRAINT "FK_case_invoice_links_garage_invoice"
           FOREIGN KEY ("invoice_id") REFERENCES "finance_invoices"("id")
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_case_invoice_links_garage_case" ON "case_invoice_links_garage" ("case_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_case_invoice_links_garage_invoice" ON "case_invoice_links_garage" ("invoice_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "case_invoice_links_garage"`);
  }
}
