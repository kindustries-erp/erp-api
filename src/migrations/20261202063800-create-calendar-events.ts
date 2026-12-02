import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tạo bảng V2 `calendar_events` lưu sự kiện lịch dùng chung toàn công ty.
 * Dùng soft delete (`is_deleted`) và index theo `start_at` để truy vấn theo tháng.
 */
export class CreateCalendarEvents20261202063800 implements MigrationInterface {
  name = 'CreateCalendarEvents20261202063800';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "calendar_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_by" uuid NOT NULL,
        "created_by_name" character varying(150),
        "title" character varying(200) NOT NULL,
        "description" text,
        "start_at" timestamptz NOT NULL,
        "end_at" timestamptz,
        "is_all_day" boolean NOT NULL DEFAULT false,
        "color_token" character varying(32) NOT NULL DEFAULT 'teal',
        "is_completed" boolean NOT NULL DEFAULT false,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_calendar_events_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_calendar_events_extra_data_object" CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_calendar_events_start_at_active"
      ON "calendar_events" ("start_at")
      WHERE "is_deleted" = false
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_calendar_events_is_deleted"
      ON "calendar_events" ("is_deleted")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_calendar_events_is_deleted"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_calendar_events_start_at_active"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "calendar_events"`);
  }
}
