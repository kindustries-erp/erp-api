import { MigrationInterface, QueryRunner } from 'typeorm';

const PROFILES = 'payroll_profiles_finance';
const SETTINGS = 'payroll_statutory_settings_finance';
const ITEMS = 'payroll_items_finance';
const RUNS = 'payroll_runs_finance';
const LINES = 'payroll_run_lines_finance';

/** Mức dự kiến cho 2027, nạp ở trạng thái chưa duyệt: kế toán duyệt xong mới chốt lương được. */
const rules = (accident: number) => ({
  employee: { social: 8, health: 1.5, unemployment: 1 },
  employer: { social: 17, health: 3, unemployment: 1, accident, union: 0 },
  socialCap: 50_600_000,
  unemploymentCap: 114_000_000,
  insuranceFloor: 5_700_000,
  personalDeduction: 15_500_000,
  dependentDeduction: 6_200_000,
  brackets: [
    { upTo: 10_000_000, rate: 5 },
    { upTo: 30_000_000, rate: 10 },
    { upTo: 60_000_000, rate: 20 },
    { upTo: 100_000_000, rate: 30 },
    { upTo: null, rate: 35 },
  ],
  flatTaxRate: 10,
  flatTaxThreshold: 2_000_000,
  overtimeRates: { weekday: 150, restDay: 200, holiday: 300 },
  overtimeExemption: 'NONE',
  unpaidDaysNoInsurance: 14,
});

export const SEED_SETTINGS = [
  {
    from: '2027-01-01',
    rules: rules(0.5),
    note: 'Dự kiến, kế toán cần đối chiếu: mức sàn đóng, biểu thuế bậc 2 và 3, ngưỡng khấu trừ 10%, kinh phí công đoàn, phần tăng ca miễn thuế',
  },
  {
    from: '2027-02-01',
    rules: rules(0.3),
    note: 'Dự kiến: tỷ lệ tai nạn lao động giảm còn 0,3% từ 01/02/2027, kế toán cần đối chiếu',
  },
];

const AUDITED = `
  "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "extra_data" jsonb NOT NULL DEFAULT '{}',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()`;
const FIRST_DAY = (column: string) =>
  `extract(day FROM "${column}") = 1 AND "${column}" >= DATE '2027-01-01'`;

/** Tính lương (KINDU-7187, 7188): hồ sơ lương, mức pháp định, khoản phát sinh, kỳ lương đã chốt. */
export class CreatePayrollFinance20270102100000 implements MigrationInterface {
  name = 'CreatePayrollFinance20270102100000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${PROFILES}" (${AUDITED},
        "employee_id" uuid NOT NULL REFERENCES "employees_management" ("id"),
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "effective_from" date NOT NULL,
        "base_salary" numeric(18,2) NOT NULL,
        "insured" boolean NOT NULL,
        "insurance_salary" numeric(18,2) NOT NULL DEFAULT 0,
        "allowances" jsonb NOT NULL DEFAULT '[]',
        "dependents" int NOT NULL DEFAULT 0,
        "tax_method" varchar(16) NOT NULL,
        "cost_splits" jsonb NOT NULL DEFAULT '[]',
        "note" text,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "updated_by" uuid,
        CONSTRAINT "ck_payroll_profiles_month" CHECK (${FIRST_DAY('effective_from')}),
        CONSTRAINT "ck_payroll_profiles_money" CHECK ("base_salary" >= 0 AND "insurance_salary" >= 0),
        CONSTRAINT "ck_payroll_profiles_dependents" CHECK ("dependents" >= 0),
        CONSTRAINT "ck_payroll_profiles_tax" CHECK ("tax_method" IN ('PROGRESSIVE', 'FLAT', 'NONE'))
      )`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_payroll_profiles_employee_month"
         ON "${PROFILES}" ("employee_id", "effective_from") WHERE "is_deleted" = false`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${SETTINGS}" (${AUDITED},
        "effective_from" date NOT NULL,
        "rules" jsonb NOT NULL,
        "note" text,
        "updated_by" uuid,
        "approved_by" uuid,
        "approved_at" timestamptz,
        CONSTRAINT "ux_payroll_settings_month" UNIQUE ("effective_from"),
        CONSTRAINT "ck_payroll_settings_month" CHECK (${FIRST_DAY('effective_from')})
      )`);
    for (const row of SEED_SETTINGS) {
      await q.query(
        `INSERT INTO "${SETTINGS}" ("effective_from", "rules", "note")
         VALUES ($1, $2::jsonb, $3) ON CONFLICT ("effective_from") DO NOTHING`,
        [row.from, JSON.stringify(row.rules), row.note],
      );
    }
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${ITEMS}" (${AUDITED},
        "employee_id" uuid NOT NULL REFERENCES "employees_management" ("id"),
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "period" date NOT NULL,
        "kind" varchar(24) NOT NULL,
        "amount" numeric(18,2) NOT NULL,
        "note" text,
        "updated_by" uuid,
        CONSTRAINT "ux_payroll_items_employee_kind" UNIQUE ("employee_id", "period", "kind"),
        CONSTRAINT "ck_payroll_items_month" CHECK (${FIRST_DAY('period')}),
        CONSTRAINT "ck_payroll_items_amount" CHECK ("amount" > 0),
        CONSTRAINT "ck_payroll_items_kind" CHECK ("kind" IN (
          'COMMISSION', 'PIECEWORK', 'BONUS', 'THIRTEENTH', 'OTHER_INCOME',
          'PENALTY', 'ADVANCE', 'OTHER_DEDUCTION'))
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${RUNS}" (${AUDITED},
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "period" date NOT NULL,
        "standard_days" numeric(4,1) NOT NULL,
        "rules" jsonb NOT NULL,
        "totals" jsonb NOT NULL,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "locked_by" uuid,
        "locked_at" timestamptz NOT NULL,
        "reopened_by" uuid,
        "reopened_at" timestamptz,
        "reopen_reason" text,
        CONSTRAINT "ck_payroll_runs_month" CHECK (${FIRST_DAY('period')})
      )`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ux_payroll_runs_branch_period"
         ON "${RUNS}" ("branch_id", "period") WHERE "is_deleted" = false`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${LINES}" (${AUDITED},
        "run_id" uuid NOT NULL REFERENCES "${RUNS}" ("id"),
        "employee_id" uuid NOT NULL REFERENCES "employees_management" ("id"),
        "period" date NOT NULL,
        "gross" numeric(18,2) NOT NULL,
        "net" numeric(18,2) NOT NULL,
        "employer_cost" numeric(18,2) NOT NULL,
        "detail" jsonb NOT NULL,
        CONSTRAINT "ux_payroll_lines_employee_period" UNIQUE ("employee_id", "period"),
        CONSTRAINT "ck_payroll_lines_net" CHECK ("net" >= 0)
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "ix_payroll_lines_run" ON "${LINES}" ("run_id")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    const [used] = (await q.query(
      `SELECT ((SELECT count(*) FROM "${PROFILES}") + (SELECT count(*) FROM "${ITEMS}")
             + (SELECT count(*) FROM "${RUNS}"))::int AS "count"`,
    )) as { count: number }[];
    if (used?.count > 0) {
      throw new Error(`Còn ${used.count} bản ghi lương, không gỡ bảng được`);
    }
    for (const table of [LINES, RUNS, ITEMS, SETTINGS, PROFILES]) {
      await q.query(`DROP TABLE IF EXISTS "${table}"`);
    }
  }
}
