import { MigrationInterface, QueryRunner } from 'typeorm';

const SLIPS = 'payroll_slips_finance';
const PAYMENTS = 'payroll_payments_finance';
const CODES = 'social_insurance_codes_finance';
const STATEMENTS = 'social_insurance_statements_finance';

const AUDITED = `
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "extra_data" jsonb NOT NULL DEFAULT '{}',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()`;
const MONTH = `extract(day FROM "period") = 1 AND "period" >= DATE '2027-01-01'`;
const EMPLOYEE = `"employee_id" uuid NOT NULL REFERENCES "employees_management" ("id")`;
const BRANCH = `"branch_id" uuid NOT NULL REFERENCES "branches_management" ("id")`;

/** Phiếu lương đã gửi, khớp tiền chi lương, mã số BHXH và thông báo C12 (KINDU-7215). */
export class CreatePayrollReconciliation20270103100000 implements MigrationInterface {
  name = 'CreatePayrollReconciliation20270103100000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${SLIPS}" (${AUDITED},
        ${EMPLOYEE}, ${BRANCH},
        "period" date NOT NULL,
        "detail" jsonb NOT NULL,
        "status" varchar(16) NOT NULL,
        "sent_by" uuid,
        "sent_at" timestamptz NOT NULL,
        "answered_by" uuid,
        "answered_at" timestamptz,
        "on_paper" boolean NOT NULL DEFAULT false,
        "reason" text,
        "reply" text,
        CONSTRAINT "ux_payroll_slips_employee_period" UNIQUE ("employee_id", "period"),
        CONSTRAINT "ck_payroll_slips_month" CHECK (${MONTH}),
        CONSTRAINT "ck_payroll_slips_status" CHECK ("status" IN ('SENT', 'CONFIRMED', 'DISPUTED')),
        CONSTRAINT "ck_payroll_slips_reason" CHECK ("status" <> 'DISPUTED' OR "reason" IS NOT NULL)
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_payroll_slips_branch_period" ON "${SLIPS}" ("branch_id", "period")`,
    );
    // voucher_id không đặt khóa ngoại: phiếu sổ quỹ bị xóa thì khoản khớp báo mất phiếu, không chặn kế toán
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${PAYMENTS}" (${AUDITED},
        "line_id" uuid NOT NULL REFERENCES "payroll_run_lines_finance" ("id"),
        ${BRANCH},
        "voucher_id" uuid NOT NULL,
        "amount" numeric(18,2) NOT NULL,
        "matched_by" uuid,
        CONSTRAINT "ux_payroll_payments_line_voucher" UNIQUE ("line_id", "voucher_id"),
        CONSTRAINT "ck_payroll_payments_amount" CHECK ("amount" > 0)
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_payroll_payments_voucher" ON "${PAYMENTS}" ("voucher_id")`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${CODES}" (${AUDITED},
        ${EMPLOYEE},
        "code" varchar(20) NOT NULL,
        "updated_by" uuid,
        CONSTRAINT "ux_social_insurance_codes_employee" UNIQUE ("employee_id"),
        CONSTRAINT "ux_social_insurance_codes_code" UNIQUE ("code")
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${STATEMENTS}" (${AUDITED},
        ${BRANCH},
        "period" date NOT NULL,
        "file_name" varchar(255) NOT NULL,
        "rows" jsonb NOT NULL,
        "notes" jsonb NOT NULL DEFAULT '{}',
        "uploaded_by" uuid,
        "uploaded_at" timestamptz NOT NULL,
        CONSTRAINT "ux_social_insurance_statements_month" UNIQUE ("branch_id", "period"),
        CONSTRAINT "ck_social_insurance_statements_month" CHECK (${MONTH})
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    const tables = [STATEMENTS, CODES, PAYMENTS, SLIPS];
    const [used] = (await q.query(
      `SELECT (${tables.map((t) => `(SELECT count(*) FROM "${t}")`).join(' + ')})::int AS "count"`,
    )) as { count: number }[];
    if (used?.count > 0) {
      throw new Error(
        `Còn ${used.count} bản ghi đối soát lương, không gỡ bảng được`,
      );
    }
    for (const table of tables) {
      await q.query(`DROP TABLE IF EXISTS "${table}"`);
    }
  }
}
