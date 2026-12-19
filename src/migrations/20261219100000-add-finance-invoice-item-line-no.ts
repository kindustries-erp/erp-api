import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Số thứ tự dòng trên hóa đơn gốc. Các dòng của một hóa đơn được chèn cùng lúc nên `created_at` bằng nhau,
 * không dùng để sắp xếp được. Dữ liệu cũ lấy theo thứ tự lưu vật lý (`ctid`); lần đồng bộ chi tiết kế tiếp
 * sẽ ghi lại theo thứ tự của Cổng. Bảng V1 không đổi.
 */
export class AddFinanceInvoiceItemLineNo20261219100000 implements MigrationInterface {
  name = 'AddFinanceInvoiceItemLineNo20261219100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "finance_invoice_items" ADD COLUMN IF NOT EXISTS "line_no" integer`,
    );
    await queryRunner.query(
      `UPDATE "finance_invoice_items" t
          SET "line_no" = s.rn
         FROM (SELECT "id", row_number() OVER (PARTITION BY "invoice_id" ORDER BY "created_at", ctid) AS rn
                 FROM "finance_invoice_items") s
        WHERE s."id" = t."id" AND t."line_no" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "finance_invoice_items" DROP COLUMN IF EXISTS "line_no"`,
    );
  }
}
