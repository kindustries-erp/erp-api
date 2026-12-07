import { MigrationInterface, QueryRunner } from 'typeorm';

const CAMPAIGNS_OLD = `'THANKS_AFTER_SERVICE', 'BIRTHDAY', 'TEST'`;
const CAMPAIGNS_NEW = `'THANKS_AFTER_SERVICE', 'BIRTHDAY', 'RECEPTION_RECEIVED', 'TEST'`;
const ANCHORS_OLD = `'RECEPTION_DELIVERED', 'CASE_DELIVERED', 'CASE_COMPLETED', 'BIRTH_DATE'`;
const ANCHORS_NEW = `'RECEPTION_DELIVERED', 'CASE_DELIVERED', 'CASE_COMPLETED', 'BIRTH_DATE', 'RECEPTION_RECEIVED'`;

/**
 * Chiến dịch `RECEPTION_RECEIVED`: tin Zalo xác nhận khi phiếu tiếp nhận xe chuyển sang Đã nhận xe
 * (plan garage-reception-zalo-notice).
 * - `customer_care_messages_garage.reception_id`: phiếu tiếp nhận của tin (tin cảm ơn vẫn dùng `case_id`).
 * - Mở rộng CHECK campaign / anchor_source.
 * - Seed dòng cài đặt (tắt, template 678505); bật ở màn Cài đặt sau khi ánh xạ tham số.
 */
export class AddReceptionReceivedCareCampaign20261207090000 implements MigrationInterface {
  name = 'AddReceptionReceivedCareCampaign20261207090000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "customer_care_messages_garage" ADD COLUMN IF NOT EXISTS "reception_id" uuid`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_care_messages_garage_reception_id" ON "customer_care_messages_garage" ("reception_id") WHERE "reception_id" IS NOT NULL`,
    );
    await this.replaceChecks(queryRunner, CAMPAIGNS_NEW, ANCHORS_NEW);
    await queryRunner.query(
      `INSERT INTO "customer_care_settings_garage" ("key", "enabled", "delay_days", "days_before", "template_id")
       VALUES ('RECEPTION_RECEIVED', false, NULL, NULL, '678505')
       ON CONFLICT ("key") DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "customer_care_messages_garage" WHERE "campaign" = 'RECEPTION_RECEIVED'`,
    );
    await queryRunner.query(
      `DELETE FROM "customer_care_settings_garage" WHERE "key" = 'RECEPTION_RECEIVED'`,
    );
    await this.replaceChecks(queryRunner, CAMPAIGNS_OLD, ANCHORS_OLD);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_customer_care_messages_garage_reception_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_care_messages_garage" DROP COLUMN IF EXISTS "reception_id"`,
    );
  }

  private async replaceChecks(
    queryRunner: QueryRunner,
    campaigns: string,
    anchors: string,
  ) {
    await queryRunner.query(
      `ALTER TABLE "customer_care_messages_garage"
         DROP CONSTRAINT IF EXISTS "CHK_customer_care_messages_garage_campaign",
         ADD CONSTRAINT "CHK_customer_care_messages_garage_campaign"
           CHECK ("campaign" IN (${campaigns})),
         DROP CONSTRAINT IF EXISTS "CHK_customer_care_messages_garage_anchor_source",
         ADD CONSTRAINT "CHK_customer_care_messages_garage_anchor_source"
           CHECK ("anchor_source" IS NULL OR "anchor_source" IN (${anchors}))`,
    );
  }
}
