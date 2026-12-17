import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `cases_garage`: bổ sung thông tin xuất hóa đơn cho Khách hàng & Bảo hiểm.
 * - `customer_identity_number`: CCCD khách hàng
 * - `insurer_tax_code`: MST công ty bảo hiểm
 * - `insurer_address`: Địa chỉ công ty bảo hiểm
 */
export class AddCasesGarageInvoiceFields20261215220500 implements MigrationInterface {
  name = 'AddCasesGarageInvoiceFields20261215220500';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage"
         ADD COLUMN IF NOT EXISTS "customer_identity_number" character varying(30),
         ADD COLUMN IF NOT EXISTS "insurer_tax_code" character varying(50),
         ADD COLUMN IF NOT EXISTS "insurer_address" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage"
         DROP COLUMN IF EXISTS "insurer_address",
         DROP COLUMN IF EXISTS "insurer_tax_code",
         DROP COLUMN IF EXISTS "customer_identity_number"`,
    );
  }
}
