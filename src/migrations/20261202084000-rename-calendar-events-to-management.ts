import { MigrationInterface, QueryRunner } from 'typeorm';

export class RenameCalendarEventsToManagement20261202084000 implements MigrationInterface {
  name = 'RenameCalendarEventsToManagement20261202084000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass('public.calendar_events') IS NOT NULL
           AND to_regclass('public.calendar_events_management') IS NULL THEN
          ALTER TABLE "calendar_events" RENAME TO "calendar_events_management";
        END IF;
      END
      $$;
    `);
    await queryRunner.query(
      `ALTER INDEX IF EXISTS "IDX_calendar_events_start_at_active" RENAME TO "IDX_calendar_events_management_start_at_active"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER INDEX IF EXISTS "IDX_calendar_events_management_start_at_active" RENAME TO "IDX_calendar_events_start_at_active"`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass('public.calendar_events_management') IS NOT NULL
           AND to_regclass('public.calendar_events') IS NULL THEN
          ALTER TABLE "calendar_events_management" RENAME TO "calendar_events";
        END IF;
      END
      $$;
    `);
  }
}
