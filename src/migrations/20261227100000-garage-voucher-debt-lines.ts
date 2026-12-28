import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phiếu thu chi garage trừ đúng khoản nợ người dùng chọn: `debt_lines` giữ khoản đã chọn của từng phiếu
 * dịch vụ, `other_note` là lý do của phần tiền không thuộc khoản nào. Rỗng = hệ thống tự chia như cũ.
 * Chỉ thêm cột, không backfill.
 */
export class GarageVoucherDebtLines20261227100000 implements MigrationInterface {
  name = 'GarageVoucherDebtLines20261227100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cashflow_voucher_case_splits_garage" ADD COLUMN IF NOT EXISTS "debt_lines" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "cashflow_vouchers_garage" ADD COLUMN IF NOT EXISTS "other_note" varchar(500)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cashflow_vouchers_garage" DROP COLUMN IF EXISTS "other_note"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cashflow_voucher_case_splits_garage" DROP COLUMN IF EXISTS "debt_lines"`,
    );
  }
}
