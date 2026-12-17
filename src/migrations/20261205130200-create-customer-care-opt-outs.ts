import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cờ không nhận tin chăm sóc khách garage (plan zalo-customer-care-garage, mục 4.5, 6.4; D5, D15).
 * Chặn theo SĐT hoặc theo Zalo user_id (webhook `user_withdraw` chỉ có user_id). Gỡ cờ bằng `revoked_at`,
 * không xóa dòng. Mỗi SĐT / user_id chỉ có 1 cờ đang hiệu lực.
 */
export class CreateCustomerCareOptOuts20261205130200 implements MigrationInterface {
  name = 'CreateCustomerCareOptOuts20261205130200';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "customer_care_opt_outs_garage" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "phone" character varying(15),
        "zalo_user_id" character varying(64),
        "customer_id" uuid,
        "source" character varying(20) NOT NULL,
        "reason" text,
        "created_by" uuid,
        "revoked_at" timestamptz,
        "revoked_by" uuid,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_customer_care_opt_outs_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_customer_care_opt_outs_garage_extra_data_object"
          CHECK (jsonb_typeof("extra_data") = 'object'),
        CONSTRAINT "FK_customer_care_opt_outs_garage_customer"
          FOREIGN KEY ("customer_id") REFERENCES "garage_customers" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_customer_care_opt_outs_garage_target"
          CHECK ("phone" IS NOT NULL OR "zalo_user_id" IS NOT NULL),
        CONSTRAINT "CHK_customer_care_opt_outs_garage_phone"
          CHECK ("phone" IS NULL OR "phone" ~ '^84[0-9]{9}$'),
        CONSTRAINT "CHK_customer_care_opt_outs_garage_source"
          CHECK ("source" IN ('ZALO_WITHDRAW', 'ZALO_BLOCK', 'STAFF'))
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_customer_care_opt_outs_garage_phone_active" ON "customer_care_opt_outs_garage" ("phone") WHERE "revoked_at" IS NULL AND "phone" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_customer_care_opt_outs_garage_zalo_user_active" ON "customer_care_opt_outs_garage" ("zalo_user_id") WHERE "revoked_at" IS NULL AND "zalo_user_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_care_opt_outs_garage_customer_id" ON "customer_care_opt_outs_garage" ("customer_id") WHERE "customer_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "customer_care_opt_outs_garage"`,
    );
  }
}
