import { MigrationInterface, QueryRunner } from 'typeorm';

const GARAGE = 'cashflow_vouchers_garage';
const MGMT = 'cashflow_vouchers_management';

/**
 * Phiếu thu chi garage chỉ gắn dòng tiền qua `cashflow_management_id`. Backfill từ hai cột id V1
 * (`erp_bank_transaction_id`, `erp_cash_voucher_id`, cùng UUID với dòng tiền V2) rồi gỡ cột.
 * Còn phiếu gắn id V1 mà không có dòng tiền V2 tương ứng thì dừng, không xóa cột (tránh mất liên kết).
 */
export class DropGarageVoucherV1LinkColumns20261215101000 implements MigrationInterface {
  name = 'DropGarageVoucherV1LinkColumns20261215101000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "${GARAGE}" g
          SET "cashflow_management_id" = COALESCE(g."erp_bank_transaction_id", g."erp_cash_voucher_id")
        WHERE g."cashflow_management_id" IS NULL
          AND COALESCE(g."erp_bank_transaction_id", g."erp_cash_voucher_id") IS NOT NULL
          AND EXISTS (SELECT 1 FROM "${MGMT}" m
                       WHERE m."id" = COALESCE(g."erp_bank_transaction_id", g."erp_cash_voucher_id"))`,
    );
    const [left] = (await queryRunner.query(
      `SELECT count(*)::int AS n FROM "${GARAGE}" g
        WHERE g."cashflow_management_id" IS NULL
          AND COALESCE(g."erp_bank_transaction_id", g."erp_cash_voucher_id") IS NOT NULL`,
    )) as { n: number }[];
    if (left.n > 0) {
      throw new Error(
        `Còn ${left.n} phiếu garage gắn id V1 nhưng không có dòng tiền V2 tương ứng; không gỡ cột để tránh mất liên kết.`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "${GARAGE}" DROP COLUMN IF EXISTS "erp_bank_transaction_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "${GARAGE}" DROP COLUMN IF EXISTS "erp_cash_voucher_id"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "${GARAGE}" ADD COLUMN IF NOT EXISTS "erp_bank_transaction_id" uuid NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "${GARAGE}" ADD COLUMN IF NOT EXISTS "erp_cash_voucher_id" uuid NULL`,
    );
    await queryRunner.query(
      `UPDATE "${GARAGE}" g
          SET "erp_bank_transaction_id" = CASE WHEN m."source_type" = 'BANK' THEN m."id" END,
              "erp_cash_voucher_id" = CASE WHEN m."source_type" = 'CASH' THEN m."id" END
         FROM "${MGMT}" m
        WHERE m."id" = g."cashflow_management_id"`,
    );
  }
}
