import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tạo bảng V2 `company_profile_management` theo chuẩn `CoreSoftDeletableEntity`
 * (bổ sung `short_name`, `extra_data`, `is_deleted`, `timestamptz`) và backfill
 * dữ liệu hồ sơ công ty từ bảng legacy `company_profile`.
 * Các cột `gdt_portal_*` giữ nguyên ở `company_profile` cho `invoice-portal.service.ts`.
 */
export class CreateCompanyProfileManagement20261129140500 implements MigrationInterface {
  name = 'CreateCompanyProfileManagement20261129140500';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "company_profile_management" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "company_name" character varying(255) NOT NULL,
        "short_name" character varying(100),
        "tax_code" character varying(50),
        "address" text,
        "mobi_phone" character varying(50),
        "email" character varying(255),
        "note" text,
        "logo" text,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_company_profile_management_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_company_profile_management_extra_data_object" CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_company_profile_management_is_deleted"
      ON "company_profile_management" ("is_deleted")
    `);

    await queryRunner.query(`
      INSERT INTO "company_profile_management" (
        "id",
        "company_name",
        "short_name",
        "tax_code",
        "address",
        "mobi_phone",
        "email",
        "note",
        "logo",
        "created_at",
        "updated_at"
      )
      SELECT
        "id",
        "company_name",
        NULL,
        "tax_code",
        "address",
        "mobi_phone",
        "email",
        "note",
        "logo",
        COALESCE("created_at", now()),
        COALESCE("updated_at", now())
      FROM "company_profile"
      ON CONFLICT ("id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_company_profile_management_is_deleted"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "company_profile_management"`,
    );
  }
}
