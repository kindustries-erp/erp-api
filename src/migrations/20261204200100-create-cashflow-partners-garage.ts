import { MigrationInterface, QueryRunner } from 'typeorm';

import {
  buildPartnerSeeds,
  type VoucherPartnerRow,
} from '../v2/modules/cashflow-vouchers-garage/helpers/cashflow-partner-key.helper';

/**
 * Danh bạ đối tượng thu chi garage: tự ghi khi lưu phiếu, dùng để gợi ý và tự điền tên + tài khoản
 * nhận. Dùng chung mọi chi nhánh. Backfill từ phiếu V2 hiện có (không sửa phiếu).
 */
export class CreateCashflowPartnersGarage20261204200100 implements MigrationInterface {
  name = 'CreateCashflowPartnersGarage20261204200100';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "cashflow_partners_garage" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        "name" character varying(255) NOT NULL,
        "name_key" character varying(255) NOT NULL,
        "payer_type" character varying(10),
        "bank_bin" character varying(10),
        "bank_code" character varying(50),
        "account_number" character varying(50) NOT NULL DEFAULT '',
        "account_name" character varying(255),
        "use_count" integer NOT NULL DEFAULT 0,
        "last_used_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_cashflow_partners_garage_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cashflow_partners_garage_key" ON "cashflow_partners_garage" ("name_key", "account_number") WHERE "is_deleted" = false`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cashflow_partners_garage_is_deleted" ON "cashflow_partners_garage" ("is_deleted")`,
    );

    if (!(await queryRunner.hasTable('cashflow_vouchers_garage'))) return;
    const rows = (await queryRunner.query(`
      SELECT "partner_name", "payer_type", "voucher_type", "qr_bank_bin", "qr_bank_code",
             "qr_account_number", "qr_account_name",
             max("created_at") AS "last_used_at", count(*)::int AS "use_count"
        FROM "cashflow_vouchers_garage"
       WHERE "is_deleted" = false AND coalesce(btrim("partner_name"), '') <> ''
       GROUP BY 1, 2, 3, 4, 5, 6, 7
    `)) as VoucherPartnerRow[];

    for (const seed of buildPartnerSeeds(rows)) {
      await queryRunner.query(
        `INSERT INTO "cashflow_partners_garage"
           ("name", "name_key", "payer_type", "bank_bin", "bank_code", "account_number",
            "account_name", "use_count", "last_used_at")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT ("name_key", "account_number") WHERE "is_deleted" = false DO NOTHING`,
        [
          seed.name,
          seed.nameKey,
          seed.payerType,
          seed.bankBin,
          seed.bankCode,
          seed.accountNumber,
          seed.accountName,
          seed.useCount,
          seed.lastUsedAt,
        ],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "cashflow_partners_garage"`);
  }
}
