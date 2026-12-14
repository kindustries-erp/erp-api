import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'finance_netoff_allocations';

/**
 * Tạo `finance_netoff_allocations`: sổ cấn trừ V2 (nguồn tiền ↔ khoản được thanh toán).
 * Dòng bất biến: đổi số = đảo rồi ghi mới. Không backfill ở đây, dữ liệu V1 được kéo
 * theo cơ chế đồng bộ khi chạm và script đối chiếu.
 */
export class CreateFinanceNetoffAllocations20261213100000 implements MigrationInterface {
  name = 'CreateFinanceNetoffAllocations20261213100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${TABLE}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "source_type" varchar(30) NOT NULL,
        "source_id" uuid NOT NULL,
        "target_type" varchar(30) NOT NULL,
        "target_id" uuid NOT NULL,
        "pool" varchar(20) NOT NULL,
        "amount" numeric(18,2) NOT NULL,
        "idempotency_key" varchar(160) NOT NULL,
        "reversal_of_id" uuid,
        "reversed_at" timestamptz,
        "reverse_reason" text,
        "origin" varchar(20) NOT NULL DEFAULT 'NATIVE',
        "mirrored_at" timestamptz,
        "note" text,
        "actor_id" varchar(64),
        CONSTRAINT "PK_finance_netoff_allocations" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_finance_netoff_allocations_amount" CHECK ("amount" > 0),
        CONSTRAINT "FK_finance_netoff_allocations_reversal"
          FOREIGN KEY ("reversal_of_id") REFERENCES "${TABLE}"("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_finance_netoff_allocations_key"
        ON "${TABLE}" ("idempotency_key")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_finance_netoff_allocations_reversal_of"
        ON "${TABLE}" ("reversal_of_id")
        WHERE "reversal_of_id" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_finance_netoff_allocations_source"
        ON "${TABLE}" ("source_type", "source_id")
        WHERE "reversed_at" IS NULL AND "reversal_of_id" IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_finance_netoff_allocations_target"
        ON "${TABLE}" ("target_type", "target_id")
        WHERE "reversed_at" IS NULL AND "reversal_of_id" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "${TABLE}"`);
  }
}
