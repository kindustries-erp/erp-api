import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tạo bảng V2 `operating_expenses_garage` (chi phí vận hành garage), tách khỏi `kgara_operating_expenses` (V1).
 * Giai đoạn kiểm thử: V1 vẫn là nơi nhập, dữ liệu chiếu một chiều V1 → V2 giữ nguyên UUID (`source = KGARA_V1`).
 * Chi nhánh là mảng `branch_ids uuid[]` (cùng kiểu employees_management), không FK, có GIN index.
 * Không chép dữ liệu ở đây: backfill bằng script `backfill-operating-expenses-garage.ts`.
 */
export class CreateOperatingExpensesGarage20261203090000 implements MigrationInterface {
  name = 'CreateOperatingExpensesGarage20261203090000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "operating_expenses_garage" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "period_year" smallint NOT NULL,
        "period_month" smallint NOT NULL,
        "period_start" date NOT NULL,
        "category_key" character varying(100) NOT NULL,
        "category_name" character varying(255) NOT NULL,
        "cost_group" character varying(20) NOT NULL,
        "amount" numeric(18,2) NOT NULL DEFAULT 0,
        "oj_amount" numeric(18,2) NOT NULL DEFAULT 0,
        "note" text,
        "recurrence_type" character varying(20),
        "recurrence_until_year" smallint,
        "recurrence_until_month" smallint,
        "recurrence_anchor_id" uuid,
        "source" character varying(20) NOT NULL DEFAULT 'NATIVE',
        "source_cashflow_voucher_id" uuid,
        "branch_ids" uuid[] NOT NULL DEFAULT '{}',
        "created_by" uuid,
        "updated_by" uuid,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_operating_expenses_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_operating_expenses_garage_period_month" CHECK ("period_month" BETWEEN 1 AND 12),
        CONSTRAINT "CHK_operating_expenses_garage_extra_data_object" CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);

    for (const [name, cols] of INDEXES) {
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "${name}" ON "operating_expenses_garage" ${cols}`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [name] of [...INDEXES].reverse()) {
      await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`);
    }
    await queryRunner.query(`DROP TABLE IF EXISTS "operating_expenses_garage"`);
  }
}

const INDEXES: ReadonlyArray<readonly [string, string]> = [
  ['IDX_operating_expenses_garage_period', '("period_year", "period_month")'],
  ['IDX_operating_expenses_garage_period_start', '("period_start")'],
  ['IDX_operating_expenses_garage_category_key', '("category_key")'],
  ['IDX_operating_expenses_garage_cost_group', '("cost_group")'],
  [
    'IDX_operating_expenses_garage_recurrence_anchor',
    '("recurrence_anchor_id")',
  ],
  [
    'IDX_operating_expenses_garage_source_voucher',
    '("source_cashflow_voucher_id")',
  ],
  ['IDX_operating_expenses_garage_branch_ids', 'USING GIN ("branch_ids")'],
  ['IDX_operating_expenses_garage_is_deleted', '("is_deleted")'],
];
