import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Danh mục khách garage (tách khỏi `erp_business_partners`):
 * - `garage_customers`: SĐT lưu dạng Zalo OA (`84` + 9 số), duy nhất trong các khách chưa xóa.
 *   `name_search` là tên bỏ dấu, chữ thường, để gợi ý theo tên.
 * - `vehicle_receptions_garage.customer_id`, `cases_garage.customer_id`: gắn khách, không bắt buộc
 *   (phiếu cũ và phiếu KGara để trống).
 * - `cases_garage.customer_phone`: SĐT trên phiếu dịch vụ.
 */
export class CreateGarageCustomers20261205100000 implements MigrationInterface {
  name = 'CreateGarageCustomers20261205100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "garage_customers" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "code" character varying(30) NOT NULL,
        "name" character varying(255) NOT NULL,
        "name_search" character varying(255) NOT NULL DEFAULT '',
        "phone" character varying(20) NOT NULL,
        "email" character varying(255),
        "address" text,
        "tax_code" character varying(50),
        "notes" text,
        "created_by" uuid,
        "updated_by" uuid,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_garage_customers_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_garage_customers_phone" CHECK ("phone" ~ '^84[0-9]{9}$'),
        CONSTRAINT "CHK_garage_customers_extra_data_object"
          CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_garage_customers_code" ON "garage_customers" ("code") WHERE "is_deleted" = false`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_garage_customers_phone" ON "garage_customers" ("phone") WHERE "is_deleted" = false`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_garage_customers_phone_prefix" ON "garage_customers" ("phone" varchar_pattern_ops) WHERE "is_deleted" = false`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_garage_customers_name_search" ON "garage_customers" ("name_search" varchar_pattern_ops) WHERE "is_deleted" = false`,
    );

    for (const table of ['vehicle_receptions_garage', 'cases_garage']) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "customer_id" uuid`,
      );
      await queryRunner.query(`
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_${table}_customer') THEN
            ALTER TABLE "${table}" ADD CONSTRAINT "FK_${table}_customer"
              FOREIGN KEY ("customer_id") REFERENCES "garage_customers" ("id") ON DELETE SET NULL;
          END IF;
        END $$
      `);
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "IDX_${table}_customer_id" ON "${table}" ("customer_id") WHERE "customer_id" IS NOT NULL`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "cases_garage" ADD COLUMN IF NOT EXISTS "customer_phone" character varying(30)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage" DROP COLUMN IF EXISTS "customer_phone"`,
    );
    for (const table of ['cases_garage', 'vehicle_receptions_garage']) {
      await queryRunner.query(
        `DROP INDEX IF EXISTS "IDX_${table}_customer_id"`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "FK_${table}_customer"`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP COLUMN IF EXISTS "customer_id"`,
      );
    }
    await queryRunner.query(`DROP TABLE IF EXISTS "garage_customers"`);
  }
}
