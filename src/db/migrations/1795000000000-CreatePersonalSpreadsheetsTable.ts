import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePersonalSpreadsheetsTable1795000000000 implements MigrationInterface {
  name = 'CreatePersonalSpreadsheetsTable1795000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "personal_spreadsheets" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "title" character varying(255) NOT NULL DEFAULT 'Bảng tính chưa đặt tên',
        "description" text,
        "active_sheet_id" character varying(64),
        "sheets" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "created_by" uuid NOT NULL,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_personal_spreadsheets_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_personal_spreadsheets_extra_data_object" CHECK (jsonb_typeof("extra_data") = 'object'),
        CONSTRAINT "CHK_personal_spreadsheets_sheets_array" CHECK (jsonb_typeof("sheets") = 'array')
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_personal_spreadsheets_created_by"
        ON "personal_spreadsheets" ("created_by");
      CREATE INDEX IF NOT EXISTS "IDX_personal_spreadsheets_is_deleted"
        ON "personal_spreadsheets" ("is_deleted");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_personal_spreadsheets_is_deleted";
      DROP INDEX IF EXISTS "IDX_personal_spreadsheets_created_by";
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "personal_spreadsheets"`);
  }
}
