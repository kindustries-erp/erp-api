import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cấn trừ một phiếu thu chi garage vào nhiều phiếu dịch vụ, mỗi phiếu DV một số tiền.
 * Phiếu cũ không có dòng tách: toàn bộ số tiền cấn vào `case_id` của phiếu như trước. Không backfill.
 */
export class CreateCashflowVoucherCaseSplitsGarage20261205090000 implements MigrationInterface {
  name = 'CreateCashflowVoucherCaseSplitsGarage20261205090000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "cashflow_voucher_case_splits_garage" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        "voucher_id" uuid NOT NULL,
        "case_id" uuid NOT NULL,
        "amount" numeric(18,2) NOT NULL,
        "sort_order" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_cashflow_voucher_case_splits_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_cashflow_voucher_case_splits_garage_amount" CHECK ("amount" > 0),
        CONSTRAINT "FK_cashflow_voucher_case_splits_garage_voucher" FOREIGN KEY ("voucher_id")
          REFERENCES "cashflow_vouchers_garage"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cashflow_voucher_case_splits_garage_voucher_case" ON "cashflow_voucher_case_splits_garage" ("voucher_id", "case_id") WHERE "is_deleted" = false`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cashflow_voucher_case_splits_garage_is_deleted" ON "cashflow_voucher_case_splits_garage" ("is_deleted")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cashflow_voucher_case_splits_garage_case" ON "cashflow_voucher_case_splits_garage" ("case_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "cashflow_voucher_case_splits_garage"`,
    );
  }
}
