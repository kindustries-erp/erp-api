import type { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = '"company_profile_management"';

/** Logo riêng cho bản in, PDF, Excel. Để trống thì chứng từ dùng cột `logo`, nên không backfill. */
export class AddCompanyDocumentLogo20261229100000 implements MigrationInterface {
  name = 'AddCompanyDocumentLogo20261229100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE ${TABLE} ADD COLUMN IF NOT EXISTS "document_logo" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE ${TABLE} DROP COLUMN IF EXISTS "document_logo"`,
    );
  }
}
