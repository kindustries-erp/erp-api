import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'cashflow_vouchers_management';
const GARAGE_FK = 'FK_cashflow_vouchers_garage_cashflow_management_id';

/** Ngày theo giờ VN của `erp_bank_transactions.trans_date` (V1 lưu UTC, không tz). */
const LOCAL_DATE = `(s."trans_date" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

/**
 * Tạo `cashflow_vouchers_management` (sao kê NH + sổ quỹ v2) và backfill 1:1 cùng `id` từ
 * `erp_bank_transactions`. Mã phiếu `BNK-|CSH-yyyymmdd-NNNN` đánh số trong ngày (giờ VN) theo
 * nguồn, sắp theo thời điểm, `stt`, `id`. Nối `cashflow_vouchers_garage.cashflow_management_id`.
 */
export class CreateCashflowVouchersManagement20261210101000 implements MigrationInterface {
  name = 'CreateCashflowVouchersManagement20261210101000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${TABLE}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        "branch_id" uuid,
        "branch_ids" uuid[] NOT NULL DEFAULT '{}',
        "voucher_code" varchar(50) NOT NULL,
        "voucher_type" varchar(20) NOT NULL,
        "status" varchar(30) NOT NULL DEFAULT 'PENDING',
        "trans_date" date NOT NULL,
        "amount" numeric(18,2) NOT NULL DEFAULT 0,
        "payment_method" varchar(50),
        "partner_id" uuid,
        "partner_name" varchar(255),
        "note" text,
        "source" varchar(20) NOT NULL DEFAULT 'MANUAL',
        "created_by" varchar(255),
        "source_type" varchar(10) NOT NULL,
        "bank_account_id" uuid,
        "cash_book_id" uuid,
        "stt" integer,
        "seq_no" varchar(255),
        "transacted_at" timestamptz NOT NULL,
        "efd_date" timestamptz,
        "reference_number" varchar(255),
        "debit_amount" numeric(18,4) NOT NULL DEFAULT 0,
        "credit_amount" numeric(18,4) NOT NULL DEFAULT 0,
        "balance" numeric(18,4),
        "description" text,
        "correspondent_name" varchar(255),
        "correspondent_account" varchar(255),
        "correspondent_bank" varchar(255),
        "correspondent_accounting_account_id" uuid,
        "category_id" uuid,
        "cashflow_classification" varchar(50),
        "cashflow_purpose" varchar(50),
        "import_batch_id" varchar(50),
        CONSTRAINT "PK_79b06b79dbedd7373b68f77b4c3" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_cashflow_vouchers_management_source_type"
          CHECK ("source_type" IN ('BANK', 'CASH')),
        CONSTRAINT "FK_cashflow_vouchers_management_branch_id"
          FOREIGN KEY ("branch_id") REFERENCES "branches_management"("id"),
        CONSTRAINT "FK_cashflow_vouchers_management_bank_account_id"
          FOREIGN KEY ("bank_account_id") REFERENCES "erp_bank_accounts"("id"),
        CONSTRAINT "FK_cashflow_vouchers_management_cash_book_id"
          FOREIGN KEY ("cash_book_id") REFERENCES "erp_cash_books"("id"),
        CONSTRAINT "FK_cashflow_vouchers_management_partner_id"
          FOREIGN KEY ("partner_id") REFERENCES "erp_business_partners"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_cashflow_vouchers_management_category_id"
          FOREIGN KEY ("category_id") REFERENCES "erp_module_categories"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_cashflow_vouchers_management_corr_account_id"
          FOREIGN KEY ("correspondent_accounting_account_id") REFERENCES "erp_chart_of_accounts"("id")
      )
    `);

    const indexes: Array<[string, string, string]> = [
      ['IDX_770c4d13b7c37a7e7513cdef8c', 'UNIQUE INDEX', '("voucher_code")'],
      ['IDX_6a82718f35afe6dbd231d32081', 'INDEX', '("voucher_type")'],
      ['IDX_1e9536db25922618f24057c5d1', 'INDEX', '("status")'],
      ['IDX_73cc0cc978fb2e7af5a9f59873', 'INDEX', '("trans_date")'],
      ['IDX_ae59f1c089312254ae1f369982', 'INDEX', '("partner_id")'],
      ['IDX_12ed90cd0afcea8b8767840ffa', 'INDEX', '("is_deleted")'],
      ['IDX_17fd1b37397934b9e3c4411f12', 'INDEX', '("bank_account_id")'],
      ['IDX_77ef8a0a0320b066944a8f5018', 'INDEX', '("cash_book_id")'],
      ['IDX_f734d0ae24bac7ef06a867f359', 'INDEX', '("reference_number")'],
      ['IDX_5e0cf0b61cebc4c5461dd7c9ff', 'INDEX', '("import_batch_id")'],
      [
        'IDX_cashflow_vouchers_management_source_date',
        'INDEX',
        '("source_type", "trans_date")',
      ],
      [
        'IDX_cashflow_vouchers_management_branch_ids',
        'INDEX',
        'USING GIN ("branch_ids")',
      ],
    ];
    for (const [name, kind, cols] of indexes) {
      await queryRunner.query(
        `CREATE ${kind} IF NOT EXISTS "${name}" ON "${TABLE}" ${cols}`,
      );
    }

    await queryRunner.query(`
      INSERT INTO "${TABLE}" (
        "id", "extra_data", "created_at", "updated_at", "is_deleted",
        "branch_id", "branch_ids", "voucher_code", "voucher_type", "status",
        "trans_date", "amount", "payment_method", "partner_id", "partner_name",
        "note", "source", "source_type", "bank_account_id", "cash_book_id",
        "stt", "seq_no", "transacted_at", "efd_date", "reference_number",
        "debit_amount", "credit_amount", "balance", "description",
        "correspondent_name", "correspondent_account", "correspondent_bank",
        "correspondent_accounting_account_id", "category_id",
        "cashflow_classification", "cashflow_purpose", "import_batch_id"
      )
      SELECT
        s."id",
        '{}'::jsonb,
        s."created_at" AT TIME ZONE 'UTC',
        s."updated_at" AT TIME ZONE 'UTC',
        s."is_deleted",
        COALESCE(s."branch_id", s."branch_ids"[1]),
        CASE
          WHEN s."branch_id" IS NOT NULL AND NOT (s."branch_id" = ANY(s."branch_ids"))
            THEN array_prepend(s."branch_id", s."branch_ids")
          ELSE s."branch_ids"
        END,
        CASE s."source_type" WHEN 'CASH' THEN 'CSH' ELSE 'BNK' END
          || '-' || to_char(${LOCAL_DATE}, 'YYYYMMDD') || '-'
          || lpad(
               ROW_NUMBER() OVER (
                 PARTITION BY s."source_type", ${LOCAL_DATE}
                 ORDER BY s."trans_date", s."stt" NULLS LAST, s."id"
               )::text, 4, '0'),
        CASE WHEN s."credit_amount" > 0 THEN 'RECEIPT' ELSE 'PAYMENT' END,
        'PAID',
        ${LOCAL_DATE},
        ROUND(GREATEST(s."credit_amount", s."debit_amount"), 2),
        CASE s."source_type" WHEN 'CASH' THEN 'Tiền mặt' ELSE 'Chuyển khoản' END,
        s."partner_id",
        s."correspondent_name",
        s."note",
        CASE WHEN s."import_batch_id" IS NOT NULL THEN 'IMPORT' ELSE 'LEGACY' END,
        s."source_type",
        s."bank_account_id",
        s."cash_book_id",
        s."stt",
        s."seq_no",
        s."trans_date" AT TIME ZONE 'UTC',
        s."efd_date" AT TIME ZONE 'UTC',
        s."reference_number",
        s."debit_amount",
        s."credit_amount",
        s."balance",
        s."description",
        s."correspondent_name",
        s."correspondent_account",
        s."correspondent_bank",
        s."correspondent_accounting_account_id",
        s."category_id",
        s."cashflow_classification",
        s."cashflow_purpose",
        s."import_batch_id"
      FROM "erp_bank_transactions" s
      WHERE s."source_type" IN ('BANK', 'CASH')
      ON CONFLICT ("id") DO NOTHING
    `);

    await queryRunner.query(`
      UPDATE "cashflow_vouchers_garage" g
         SET "cashflow_management_id" = m."id"
        FROM "${TABLE}" m
       WHERE m."id" = COALESCE(g."erp_bank_transaction_id", g."erp_cash_voucher_id")
         AND g."cashflow_management_id" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "cashflow_vouchers_garage"
        ADD CONSTRAINT "${GARAGE_FK}"
        FOREIGN KEY ("cashflow_management_id") REFERENCES "${TABLE}"("id") ON DELETE SET NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cashflow_vouchers_garage" DROP CONSTRAINT IF EXISTS "${GARAGE_FK}"`,
    );
    await queryRunner.query(
      `UPDATE "cashflow_vouchers_garage" SET "cashflow_management_id" = NULL WHERE "cashflow_management_id" IS NOT NULL`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "${TABLE}"`);
  }
}
