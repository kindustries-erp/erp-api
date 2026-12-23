import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `sinvoice_configs.app_kid`: header `APP-KID` khi xác thực SInvoice bằng API key (CNTT Viettel cấp).
 * `X-API-KEY` lưu ở cột `app_key` có sẵn; `X-KID` là tài khoản (`username`).
 */
export class AddSinvoiceAppKid20261221130000 implements MigrationInterface {
  name = 'AddSinvoiceAppKid20261221130000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sinvoice_configs" ADD COLUMN IF NOT EXISTS "app_kid" varchar(100)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sinvoice_configs" DROP COLUMN IF EXISTS "app_kid"`,
    );
  }
}
