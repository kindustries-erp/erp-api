import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hóa đơn nháp Viettel SInvoice từ phiếu dịch vụ garage.
 * - `sinvoice_configs`: thêm mẫu (`template_code`), ký hiệu (`invoice_series`), loại hóa đơn (`invoice_type`)
 *   dùng chung một bộ cho toàn hệ thống.
 * - `case_einvoice_drafts_garage`: mỗi lần gửi nháp một dòng. Unique một phần `(case_id, buyer_role)` khi
 *   chưa xóa và chưa `FAILED` để bấm đồng thời không tạo hai nháp. Bảng mới, không backfill.
 */
export class AddCaseEinvoiceDraftsGarage20261221120000 implements MigrationInterface {
  name = 'AddCaseEinvoiceDraftsGarage20261221120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sinvoice_configs"
         ADD COLUMN IF NOT EXISTS "template_code" varchar(20),
         ADD COLUMN IF NOT EXISTS "invoice_series" varchar(25),
         ADD COLUMN IF NOT EXISTS "invoice_type" varchar(10) DEFAULT '1'`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "case_einvoice_drafts_garage" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "case_id" uuid NOT NULL,
        "buyer_role" varchar(20) NOT NULL,
        "attempt" integer NOT NULL DEFAULT 1,
        "transaction_uuid" varchar(36) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "supplier_tax_code" varchar(32) NOT NULL,
        "template_code" varchar(20) NOT NULL,
        "invoice_series" varchar(25) NOT NULL,
        "total_amount_with_tax" numeric(18,2) NOT NULL DEFAULT 0,
        "request_payload" jsonb,
        "response_payload" jsonb,
        "error_message" text,
        "invoice_no" varchar(35),
        "reservation_code" varchar(100),
        "issued_at" timestamptz,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        CONSTRAINT "PK_case_einvoice_drafts_garage" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_case_einvoice_drafts_garage_uuid" UNIQUE ("transaction_uuid"),
        CONSTRAINT "CHK_case_einvoice_drafts_garage_role" CHECK ("buyer_role" IN ('CUSTOMER', 'INSURER')),
        CONSTRAINT "CHK_case_einvoice_drafts_garage_status" CHECK ("status" IN ('PENDING', 'SENT', 'ISSUED', 'FAILED')),
        CONSTRAINT "FK_case_einvoice_drafts_garage_case" FOREIGN KEY ("case_id")
          REFERENCES "cases_garage"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_case_einvoice_drafts_garage_case" ON "case_einvoice_drafts_garage" ("case_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_case_einvoice_drafts_garage_live"
         ON "case_einvoice_drafts_garage" ("case_id", "buyer_role")
         WHERE "is_deleted" = false AND "status" <> 'FAILED'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "case_einvoice_drafts_garage"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sinvoice_configs"
         DROP COLUMN IF EXISTS "invoice_type",
         DROP COLUMN IF EXISTS "invoice_series",
         DROP COLUMN IF EXISTS "template_code"`,
    );
  }
}
