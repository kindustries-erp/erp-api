import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Chế độ kế toán của công ty: `TT200` (B01-DN/B02-DN/B03-DN, mặc định) hoặc `TT133`
 * (B01-DNN/B02-DNN/B03-DNN). Báo cáo tài chính V2 chọn bộ chỉ tiêu theo cột này.
 */
export class AddCompanyAccountingRegime20261222230000 implements MigrationInterface {
  name = 'AddCompanyAccountingRegime20261222230000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "company_profile_management"
        ADD COLUMN IF NOT EXISTS "accounting_regime" varchar(10) NOT NULL DEFAULT 'TT200'
    `);
    await queryRunner.query(`
      ALTER TABLE "company_profile_management"
        DROP CONSTRAINT IF EXISTS "CHK_company_profile_management_accounting_regime"
    `);
    await queryRunner.query(`
      ALTER TABLE "company_profile_management"
        ADD CONSTRAINT "CHK_company_profile_management_accounting_regime"
        CHECK ("accounting_regime" IN ('TT200', 'TT133'))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "company_profile_management"
        DROP CONSTRAINT IF EXISTS "CHK_company_profile_management_accounting_regime"
    `);
    await queryRunner.query(`
      ALTER TABLE "company_profile_management" DROP COLUMN IF EXISTS "accounting_regime"
    `);
  }
}
