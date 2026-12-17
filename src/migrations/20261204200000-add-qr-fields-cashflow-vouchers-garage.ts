import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phiếu thu chi garage V2: thêm 6 cột thông tin chuyển khoản + QR, cùng kiểu với phiếu V1
 * (`kgara_cashflow_vouchers.qr_*`). Phiếu V2 và V1 dùng chung UUID, nên chép QR sẵn có từ V1 sang
 * các phiếu V2 chưa có QR. Không ghi đè dữ liệu V2 đã có, không động vào bảng V1.
 */
export class AddQrFieldsCashflowVouchersGarage20261204200000 implements MigrationInterface {
  name = 'AddQrFieldsCashflowVouchersGarage20261204200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        ADD COLUMN IF NOT EXISTS "qr_company_account_id" uuid NULL,
        ADD COLUMN IF NOT EXISTS "qr_bank_bin" character varying(10) NULL,
        ADD COLUMN IF NOT EXISTS "qr_bank_code" character varying(50) NULL,
        ADD COLUMN IF NOT EXISTS "qr_account_number" character varying(50) NULL,
        ADD COLUMN IF NOT EXISTS "qr_account_name" character varying(255) NULL,
        ADD COLUMN IF NOT EXISTS "qr_transfer_content" character varying(255) NULL
    `);

    const [{ exists }] = (await queryRunner.query(
      `SELECT to_regclass('public.kgara_cashflow_vouchers') IS NOT NULL AS "exists"`,
    )) as Array<{ exists: boolean }>;
    if (!exists) return;

    await queryRunner.query(`
      UPDATE "cashflow_vouchers_garage" v
         SET "qr_company_account_id" = l."qr_company_account_id",
             "qr_bank_bin" = l."qr_bank_bin",
             "qr_bank_code" = l."qr_bank_code",
             "qr_account_number" = l."qr_account_number",
             "qr_account_name" = l."qr_account_name",
             "qr_transfer_content" = l."qr_transfer_content"
        FROM "kgara_cashflow_vouchers" l
       WHERE l."id" = v."id"
         AND v."qr_account_number" IS NULL
         AND v."qr_company_account_id" IS NULL
         AND (l."qr_account_number" IS NOT NULL OR l."qr_company_account_id" IS NOT NULL)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        DROP COLUMN IF EXISTS "qr_transfer_content",
        DROP COLUMN IF EXISTS "qr_account_name",
        DROP COLUMN IF EXISTS "qr_account_number",
        DROP COLUMN IF EXISTS "qr_bank_code",
        DROP COLUMN IF EXISTS "qr_bank_bin",
        DROP COLUMN IF EXISTS "qr_company_account_id"
    `);
  }
}
