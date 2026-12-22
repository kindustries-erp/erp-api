import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Dòng xuất hóa đơn của phiếu dịch vụ garage (chế độ "Xuất hóa đơn theo hạng mục riêng").
 * - `cases_garage.separate_invoice_lines`: cờ bật chế độ theo từng phiếu, mặc định tắt.
 * - `case_invoice_lines_garage`: hạng mục in trên hóa đơn, khác dòng thực làm (`case_lines_garage`)
 *   nhưng tổng có thuế phải bằng tổng phiếu. Không tham gia tính tiền, công nợ hay giá vốn.
 * Bảng mới, không backfill.
 */
export class AddCaseInvoiceLinesGarage20261220100000 implements MigrationInterface {
  name = 'AddCaseInvoiceLinesGarage20261220100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage" ADD COLUMN IF NOT EXISTS "separate_invoice_lines" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "case_invoice_lines_garage" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "case_id" uuid NOT NULL,
        "line_number" integer NOT NULL DEFAULT 0,
        "description" text,
        "product_code" varchar(100),
        "product_name" varchar(255),
        "product_type_code" varchar(50),
        "unit_name" varchar(50),
        "quantity" numeric(18,4),
        "unit_price" numeric(18,2),
        "line_discount_amount" numeric(18,2),
        "tax_rate" numeric(5,2),
        "amount_before_tax" numeric(18,2) NOT NULL DEFAULT 0,
        "amount_with_tax" numeric(18,2) NOT NULL DEFAULT 0,
        "source_line_id" uuid,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "updated_by" uuid,
        CONSTRAINT "PK_case_invoice_lines_garage" PRIMARY KEY ("id"),
        CONSTRAINT "FK_case_invoice_lines_garage_case" FOREIGN KEY ("case_id")
          REFERENCES "cases_garage"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_case_invoice_lines_garage_case" ON "case_invoice_lines_garage" ("case_id") WHERE "is_deleted" = false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "case_invoice_lines_garage"`);
    await queryRunner.query(
      `ALTER TABLE "cases_garage" DROP COLUMN IF EXISTS "separate_invoice_lines"`,
    );
  }
}
