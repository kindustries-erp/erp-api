import { MigrationInterface, QueryRunner } from 'typeorm';

const SHEETS = 'attendance_sheets_management';
const ENTRIES = 'attendance_entries_management';

/**
 * Bảng công (KINDU-7178): mỗi chi nhánh mỗi tháng một bảng, mỗi nhân viên mỗi ngày một ô.
 * Người làm nhiều chi nhánh chỉ được chấm một nơi trong một ngày nên không tính công hai lần.
 */
export class CreateAttendanceManagement20270101100000 implements MigrationInterface {
  name = 'CreateAttendanceManagement20270101100000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${SHEETS}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "period" date NOT NULL,
        "standard_days" numeric(4,1) NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'DRAFT',
        "locked_by" uuid,
        "locked_at" timestamptz,
        "reopened_by" uuid,
        "reopened_at" timestamptz,
        "reopen_reason" text,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ux_attendance_sheets_branch_period" UNIQUE ("branch_id", "period"),
        CONSTRAINT "ck_attendance_sheets_period" CHECK (
          extract(day FROM "period") = 1 AND "period" >= DATE '2027-01-01'),
        CONSTRAINT "ck_attendance_sheets_status" CHECK ("status" IN ('DRAFT', 'LOCKED')),
        CONSTRAINT "ck_attendance_sheets_standard_days" CHECK (
          "standard_days" > 0 AND "standard_days" <= 31)
      )
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${ENTRIES}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "sheet_id" uuid NOT NULL REFERENCES "${SHEETS}" ("id") ON DELETE CASCADE,
        "employee_id" uuid NOT NULL REFERENCES "employees_management" ("id"),
        "work_date" date NOT NULL,
        "code" varchar(2) NOT NULL,
        "work_value" numeric(3,2) NOT NULL,
        "overtime_hours" numeric(4,2) NOT NULL DEFAULT 0,
        "source" varchar(16) NOT NULL DEFAULT 'MANUAL',
        "raw_value" varchar(64),
        "updated_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "ux_attendance_entries_employee_date" UNIQUE ("employee_id", "work_date"),
        CONSTRAINT "ck_attendance_entries_code" CHECK ("code" IN ('X', 'N', 'P', 'L', 'K', 'CN')),
        CONSTRAINT "ck_attendance_entries_source" CHECK ("source" IN ('MANUAL', 'IMPORT')),
        CONSTRAINT "ck_attendance_entries_overtime" CHECK (
          "overtime_hours" >= 0 AND "overtime_hours" <= 24)
      )
    `);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_attendance_entries_sheet" ON "${ENTRIES}" ("sheet_id")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    const [used] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${ENTRIES}"`,
    )) as { count: number }[];
    if (used?.count > 0) {
      throw new Error(`Còn ${used.count} ô công, không gỡ bảng được`);
    }
    await q.query(`DROP TABLE IF EXISTS "${ENTRIES}"`);
    await q.query(`DROP TABLE IF EXISTS "${SHEETS}"`);
  }
}
