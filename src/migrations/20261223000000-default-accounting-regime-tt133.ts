import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Chế độ kế toán mặc định đổi sang `TT133` (B01-DNN/B02-DNN/B03-DNN).
 * `down` chỉ trả DEFAULT về `TT200`, giữ nguyên dữ liệu.
 * Cột vừa thêm ở `20261222230000` nên hồ sơ đang `TT200` chỉ là giá trị mặc định cũ: chuyển luôn sang `TT133`.
 */
export class DefaultAccountingRegimeTt13320261223000000 implements MigrationInterface {
  name = 'DefaultAccountingRegimeTt13320261223000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "company_profile_management" ALTER COLUMN "accounting_regime" SET DEFAULT 'TT133'`,
    );
    await queryRunner.query(
      `UPDATE "company_profile_management" SET "accounting_regime" = 'TT133' WHERE "accounting_regime" = 'TT200'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "company_profile_management" ALTER COLUMN "accounting_regime" SET DEFAULT 'TT200'`,
    );
    // Không đổi dữ liệu: không phân biệt được hồ sơ nào do người dùng chủ động chọn TT133.
  }
}
