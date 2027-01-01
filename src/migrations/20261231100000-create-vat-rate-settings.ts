import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thuế suất VAT mặc định theo ngày hiệu lực, một chỗ cho mọi phép tính ở API và web (KINDU-6956).
 * Mỗi dòng là một mức áp dụng từ `effective_from` tới khi có mức sau. Seed: 8% (Nghị quyết 204/2025/QH15,
 * hết 31/12/2026), rồi 10% từ 01/01/2027. Không sửa dữ liệu phiếu và hóa đơn đã có.
 */
export class CreateVatRateSettings20261231100000 implements MigrationInterface {
  name = 'CreateVatRateSettings20261231100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "vat_rate_settings" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "rate" numeric(5,2) NOT NULL,
        "effective_from" date NOT NULL,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_vat_rate_settings_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_vat_rate_settings_rate" CHECK ("rate" BETWEEN 0 AND 100)
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_vat_rate_settings_effective_from"
      ON "vat_rate_settings" ("effective_from") WHERE "is_deleted" = false
    `);
    await queryRunner.query(`
      INSERT INTO "vat_rate_settings" ("rate", "effective_from")
      VALUES (8, '2025-07-01'), (10, '2027-01-01')
      ON CONFLICT ("effective_from") WHERE "is_deleted" = false DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "vat_rate_settings"`);
  }
}
