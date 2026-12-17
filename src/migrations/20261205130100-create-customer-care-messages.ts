import { MigrationInterface, QueryRunner } from 'typeorm';

const CUSTOMER_CARE_MESSAGE_STATUSES = [
  'PENDING',
  'SENDING',
  'SENT',
  'DELIVERED',
  'UNKNOWN',
  'FAILED',
  'SKIPPED_NO_CUSTOMER',
  'SKIPPED_INVALID_PHONE',
  'SKIPPED_DEDUPE',
  'SKIPPED_FREQUENCY',
  'SKIPPED_OPT_OUT',
  'SKIPPED_EXPIRED',
  'SKIPPED_DEV',
  'CANCELLED_STALE',
  'CANCELLED_DISABLED',
] as const;

const inList = (values: readonly string[]) =>
  values.map((v) => `'${v}'`).join(', ');

/**
 * Hàng đợi kiêm nhật ký tin ZBS và đánh giá của khách (plan zalo-customer-care-garage, mục 6.2, 6.3).
 * - `customer_care_messages_garage`: 1 dòng mỗi tin. `dedupe_key` UNIQUE chặn gửi trùng (1 tin/phiếu,
 *   1 tin sinh nhật/năm); `tracking_id` gửi kèm ZBS để ghép webhook. `customer_id`, `phone` để trống được
 *   cho tin bị bỏ qua (`SKIPPED_NO_CUSTOMER`, `SKIPPED_INVALID_PHONE`). Không chứa token.
 * - `customer_care_feedbacks_garage`: mỗi tin tối đa 1 đánh giá (`message_id` UNIQUE).
 */
export class CreateCustomerCareMessages20261205130100 implements MigrationInterface {
  name = 'CreateCustomerCareMessages20261205130100';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "customer_care_messages_garage" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "campaign" character varying(50) NOT NULL,
        "case_id" uuid,
        "customer_id" uuid,
        "phone" character varying(15),
        "dedupe_key" character varying(120) NOT NULL,
        "anchor_at" timestamptz,
        "anchor_source" character varying(30),
        "scheduled_at" timestamptz NOT NULL DEFAULT now(),
        "status" character varying(30) NOT NULL DEFAULT 'PENDING',
        "skip_reason" text,
        "dedupe_of_message_id" uuid,
        "template_id" character varying(50),
        "template_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "tracking_id" character varying(64) NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
        "zalo_msg_id" character varying(64),
        "price_estimate" numeric(12,2),
        "error_code" integer,
        "error_message" text,
        "attempts" smallint NOT NULL DEFAULT 0,
        "sent_at" timestamptz,
        "delivered_at" timestamptz,
        "voucher_code" character varying(20),
        "voucher_expires_at" timestamptz,
        "voucher_redeemed_at" timestamptz,
        "voucher_redeemed_case_id" uuid,
        "voucher_redeemed_by" uuid,
        "voucher_discount_amount" numeric(18,2),
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_customer_care_messages_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_customer_care_messages_garage_extra_data_object"
          CHECK (jsonb_typeof("extra_data") = 'object'),
        CONSTRAINT "UQ_customer_care_messages_garage_dedupe_key" UNIQUE ("dedupe_key"),
        CONSTRAINT "UQ_customer_care_messages_garage_tracking_id" UNIQUE ("tracking_id"),
        CONSTRAINT "UQ_customer_care_messages_garage_voucher_code" UNIQUE ("voucher_code"),
        CONSTRAINT "FK_customer_care_messages_garage_case"
          FOREIGN KEY ("case_id") REFERENCES "cases_garage" ("id") ON DELETE SET NULL,
        CONSTRAINT "FK_customer_care_messages_garage_customer"
          FOREIGN KEY ("customer_id") REFERENCES "garage_customers" ("id") ON DELETE SET NULL,
        CONSTRAINT "FK_customer_care_messages_garage_dedupe_of"
          FOREIGN KEY ("dedupe_of_message_id") REFERENCES "customer_care_messages_garage" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_customer_care_messages_garage_campaign"
          CHECK ("campaign" IN ('THANKS_AFTER_SERVICE', 'BIRTHDAY', 'TEST')),
        CONSTRAINT "CHK_customer_care_messages_garage_status"
          CHECK ("status" IN (${inList(CUSTOMER_CARE_MESSAGE_STATUSES)})),
        CONSTRAINT "CHK_customer_care_messages_garage_anchor_source"
          CHECK ("anchor_source" IS NULL OR "anchor_source" IN
            ('RECEPTION_DELIVERED', 'CASE_DELIVERED', 'CASE_COMPLETED', 'BIRTH_DATE')),
        CONSTRAINT "CHK_customer_care_messages_garage_phone"
          CHECK ("phone" IS NULL OR "phone" ~ '^84[0-9]{9}$'),
        CONSTRAINT "CHK_customer_care_messages_garage_attempts" CHECK ("attempts" >= 0),
        CONSTRAINT "CHK_customer_care_messages_garage_template_data_object"
          CHECK (jsonb_typeof("template_data") = 'object')
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_care_messages_garage_status_scheduled" ON "customer_care_messages_garage" ("status", "scheduled_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_care_messages_garage_phone_sent" ON "customer_care_messages_garage" ("phone", "sent_at") WHERE "phone" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_care_messages_garage_case_id" ON "customer_care_messages_garage" ("case_id") WHERE "case_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_care_messages_garage_customer_id" ON "customer_care_messages_garage" ("customer_id") WHERE "customer_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_care_messages_garage_zalo_msg_id" ON "customer_care_messages_garage" ("zalo_msg_id") WHERE "zalo_msg_id" IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "customer_care_feedbacks_garage" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "message_id" uuid NOT NULL,
        "case_id" uuid,
        "customer_id" uuid,
        "rating" smallint NOT NULL,
        "comment" text,
        "source" character varying(20) NOT NULL DEFAULT 'ZALO_RATING',
        "received_at" timestamptz NOT NULL DEFAULT now(),
        "handling_status" character varying(20) NOT NULL DEFAULT 'NEW',
        "handled_by" uuid,
        "handled_at" timestamptz,
        "handling_note" text,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_customer_care_feedbacks_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_customer_care_feedbacks_garage_extra_data_object"
          CHECK (jsonb_typeof("extra_data") = 'object'),
        CONSTRAINT "UQ_customer_care_feedbacks_garage_message_id" UNIQUE ("message_id"),
        CONSTRAINT "FK_customer_care_feedbacks_garage_message"
          FOREIGN KEY ("message_id") REFERENCES "customer_care_messages_garage" ("id"),
        CONSTRAINT "FK_customer_care_feedbacks_garage_case"
          FOREIGN KEY ("case_id") REFERENCES "cases_garage" ("id") ON DELETE SET NULL,
        CONSTRAINT "FK_customer_care_feedbacks_garage_customer"
          FOREIGN KEY ("customer_id") REFERENCES "garage_customers" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_customer_care_feedbacks_garage_rating" CHECK ("rating" BETWEEN 1 AND 5),
        CONSTRAINT "CHK_customer_care_feedbacks_garage_source" CHECK ("source" IN ('ZALO_RATING')),
        CONSTRAINT "CHK_customer_care_feedbacks_garage_handling_status"
          CHECK ("handling_status" IN ('NEW', 'CONTACTED', 'RESOLVED'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_care_feedbacks_garage_handling" ON "customer_care_feedbacks_garage" ("handling_status", "received_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "customer_care_feedbacks_garage"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "customer_care_messages_garage"`,
    );
  }
}
