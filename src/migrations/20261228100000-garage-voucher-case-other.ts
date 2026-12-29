import type { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = '"cashflow_voucher_case_splits_garage"';
const CHECK = '"CHK_cashflow_voucher_case_splits_garage_amount"';

/**
 * Tiền khác của từng phiếu dịch vụ trong phiếu thu chi garage: `other_amount`, `other_note`. `amount` vẫn chỉ
 * là phần trừ công nợ, nên được bằng 0 khi dòng chỉ có tiền khác. Không backfill.
 */
export class GarageVoucherCaseOther20261228100000 implements MigrationInterface {
  name = 'GarageVoucherCaseOther20261228100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE ${TABLE} ADD COLUMN IF NOT EXISTS "other_amount" numeric(18,2) NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE ${TABLE} ADD COLUMN IF NOT EXISTS "other_note" varchar(500)`,
    );
    await queryRunner.query(
      `ALTER TABLE ${TABLE} DROP CONSTRAINT IF EXISTS ${CHECK}`,
    );
    await queryRunner.query(
      `ALTER TABLE ${TABLE} ADD CONSTRAINT ${CHECK} CHECK ("amount" >= 0 AND "other_amount" >= 0 AND "amount" + "other_amount" > 0)`,
    );
  }

  /** Gỡ cột làm mất tiền khác đã nhập, nên có dữ liệu thì dừng. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const used = (await queryRunner.query(
      `SELECT 1 FROM ${TABLE} WHERE "other_amount" > 0 LIMIT 1`,
    )) as unknown[];
    if (used.length)
      throw new Error(
        'Đã có phiếu dùng tiền Khác theo phiếu dịch vụ, không gỡ cột để khỏi mất dữ liệu',
      );
    await queryRunner.query(
      `ALTER TABLE ${TABLE} DROP CONSTRAINT IF EXISTS ${CHECK}`,
    );
    await queryRunner.query(
      `ALTER TABLE ${TABLE} DROP COLUMN IF EXISTS "other_note"`,
    );
    await queryRunner.query(
      `ALTER TABLE ${TABLE} DROP COLUMN IF EXISTS "other_amount"`,
    );
    await queryRunner.query(
      `ALTER TABLE ${TABLE} ADD CONSTRAINT ${CHECK} CHECK ("amount" > 0)`,
    );
  }
}
