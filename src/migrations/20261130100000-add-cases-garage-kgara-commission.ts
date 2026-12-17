import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hoa hồng chung (KGara `TienFeedback`) của vụ việc garage v2. Số này đã được cộng vào chi phí và
 * trừ khỏi lãi; cột riêng để hiện thành khoản và dựng dòng phải trả. HH giám định viên và môi giới
 * đã có trong `quote_detail`.
 */
export class AddCasesGarageKgaraCommission20261130100000 implements MigrationInterface {
  name = 'AddCasesGarageKgaraCommission20261130100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage" ADD COLUMN IF NOT EXISTS "kgara_commission_amount" numeric(18,2) NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage" DROP COLUMN IF EXISTS "kgara_commission_amount"`,
    );
  }
}
