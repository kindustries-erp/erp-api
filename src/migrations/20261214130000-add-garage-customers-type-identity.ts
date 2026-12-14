import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `garage_customers`: phân loại khách cá nhân/công ty.
 * - `customer_type` (`INDIVIDUAL` | `COMPANY`, mặc định `INDIVIDUAL`); khách cũ có `tax_code` chuyển thành `COMPANY`.
 * - `identity_number` (CCCD) cho cá nhân.
 * - CCCD và MST duy nhất trong các khách chưa xóa (unique partial).
 */
export class AddGarageCustomersTypeIdentity20261214130000 implements MigrationInterface {
  name = 'AddGarageCustomersTypeIdentity20261214130000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "garage_customers"
         ADD COLUMN IF NOT EXISTS "customer_type" character varying(20) NOT NULL DEFAULT 'INDIVIDUAL',
         ADD COLUMN IF NOT EXISTS "identity_number" character varying(20)`,
    );
    await queryRunner.query(
      `UPDATE "garage_customers" SET "tax_code" = NULL WHERE btrim("tax_code") = ''`,
    );
    await queryRunner.query(
      `UPDATE "garage_customers" SET "customer_type" = 'COMPANY' WHERE "tax_code" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "garage_customers" ADD CONSTRAINT "CHK_garage_customers_type"
         CHECK ("customer_type" IN ('INDIVIDUAL', 'COMPANY'))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_garage_customers_tax_code"
         ON "garage_customers" ("tax_code")
         WHERE "is_deleted" = false AND "tax_code" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_garage_customers_identity_number"
         ON "garage_customers" ("identity_number")
         WHERE "is_deleted" = false AND "identity_number" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_garage_customers_identity_number"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_garage_customers_tax_code"`,
    );
    await queryRunner.query(
      `ALTER TABLE "garage_customers" DROP CONSTRAINT IF EXISTS "CHK_garage_customers_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "garage_customers"
         DROP COLUMN IF EXISTS "identity_number",
         DROP COLUMN IF EXISTS "customer_type"`,
    );
  }
}
