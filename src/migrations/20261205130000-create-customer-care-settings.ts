import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cấu hình chiến dịch chăm sóc khách garage qua Zalo ZBS (plan zalo-customer-care-garage, mục 4.0, 6.1).
 * Mỗi dòng là một chiến dịch, seed ở trạng thái tắt:
 * - `THANKS_AFTER_SERVICE`: gửi sau `delay_days` (1–30, mặc định 3) ngày kể từ ngày giao xe, template 678505.
 * - `BIRTHDAY` (GĐ2): gửi trước `days_before` (0–7, mặc định 0) ngày.
 * Không có cột token: token Zalo chỉ nằm trong env (D10).
 */
export class CreateCustomerCareSettings20261205130000 implements MigrationInterface {
  name = 'CreateCustomerCareSettings20261205130000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "customer_care_settings_garage" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "key" character varying(50) NOT NULL,
        "enabled" boolean NOT NULL DEFAULT false,
        "delay_days" smallint,
        "days_before" smallint,
        "send_hour_from" smallint NOT NULL DEFAULT 8,
        "send_hour_to" smallint NOT NULL DEFAULT 21,
        "skip_sunday" boolean NOT NULL DEFAULT true,
        "template_id" character varying(50),
        "template_param_map" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "active_from" timestamptz,
        "dedupe_days" smallint NOT NULL DEFAULT 7,
        "max_per_phone_30d" smallint NOT NULL DEFAULT 2,
        "low_rating_threshold" smallint NOT NULL DEFAULT 3,
        "low_rating_notify_user_ids" uuid[] NOT NULL DEFAULT '{}'::uuid[],
        "voucher_config" jsonb,
        "created_by" uuid,
        "updated_by" uuid,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_customer_care_settings_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_customer_care_settings_garage_extra_data_object"
          CHECK (jsonb_typeof("extra_data") = 'object'),
        CONSTRAINT "UQ_customer_care_settings_garage_key" UNIQUE ("key"),
        CONSTRAINT "CHK_customer_care_settings_garage_delay_days"
          CHECK ("delay_days" IS NULL OR "delay_days" BETWEEN 1 AND 30),
        CONSTRAINT "CHK_customer_care_settings_garage_days_before"
          CHECK ("days_before" IS NULL OR "days_before" BETWEEN 0 AND 7),
        CONSTRAINT "CHK_customer_care_settings_garage_send_hours"
          CHECK ("send_hour_from" BETWEEN 0 AND 23 AND "send_hour_to" BETWEEN 1 AND 24
            AND "send_hour_from" < "send_hour_to"),
        CONSTRAINT "CHK_customer_care_settings_garage_dedupe_days"
          CHECK ("dedupe_days" >= 0),
        CONSTRAINT "CHK_customer_care_settings_garage_max_per_phone_30d"
          CHECK ("max_per_phone_30d" >= 1),
        CONSTRAINT "CHK_customer_care_settings_garage_low_rating_threshold"
          CHECK ("low_rating_threshold" BETWEEN 1 AND 5),
        CONSTRAINT "CHK_customer_care_settings_garage_template_param_map_object"
          CHECK (jsonb_typeof("template_param_map") = 'object'),
        CONSTRAINT "CHK_customer_care_settings_garage_voucher_config_object"
          CHECK ("voucher_config" IS NULL OR jsonb_typeof("voucher_config") = 'object')
      )
    `);
    await queryRunner.query(`
      INSERT INTO "customer_care_settings_garage" ("key", "enabled", "delay_days", "days_before", "template_id")
      VALUES
        ('THANKS_AFTER_SERVICE', false, 3, NULL, '678505'),
        ('BIRTHDAY', false, NULL, 0, NULL)
      ON CONFLICT ("key") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "customer_care_settings_garage"`,
    );
  }
}
