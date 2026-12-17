import { MigrationInterface, QueryRunner } from 'typeorm';

/** Mã cảnh báo dữ liệu của vụ việc garage v2, do quy tắc tính của V2 ghi khi chiếu phiếu. */
export class AddDataWarningsCasesGarage20261129133000 implements MigrationInterface {
  name = 'AddDataWarningsCasesGarage20261129133000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage" ADD COLUMN IF NOT EXISTS "data_warnings" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage" DROP COLUMN IF EXISTS "data_warnings"`,
    );
  }
}
