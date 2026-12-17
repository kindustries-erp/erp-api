import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Khoản ghi nhận hoa hồng theo đơn đã trả từ dữ liệu cũ (trước khi có phiếu chi 6.1, 6.2, 6.3).
 * `WITHIN_PAID`: đã nằm trong tiền chi thường, không đổi tổng đã trả. `OUTSIDE`: trả ngoài, cộng
 * thêm vào đã trả. Không sinh phiếu chi, không đổi quỹ và P&L. Hoàn tác theo `batch_id`.
 */
export class CreateCommissionSettlementsGarage20261130150000 implements MigrationInterface {
  name = 'CreateCommissionSettlementsGarage20261130150000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "commission_settlements_garage" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "case_id" uuid NOT NULL,
        "commission_type" character varying(20) NOT NULL,
        "amount" numeric(18,2) NOT NULL,
        "method" character varying(20) NOT NULL,
        "source" character varying(30) NOT NULL,
        "paid_date" date,
        "note" text,
        "batch_id" character varying(64) NOT NULL,
        "created_by" character varying(255),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        "deleted_at" timestamptz,
        CONSTRAINT "PK_commission_settlements_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_commission_settlements_garage_type" CHECK ("commission_type" IN ('GENERAL', 'ASSESSOR', 'BROKER')),
        CONSTRAINT "CHK_commission_settlements_garage_method" CHECK ("method" IN ('WITHIN_PAID', 'OUTSIDE')),
        CONSTRAINT "CHK_commission_settlements_garage_source" CHECK ("source" IN ('AUTO_SPLIT', 'ACCOUNTANT_LIST')),
        CONSTRAINT "CHK_commission_settlements_garage_amount" CHECK ("amount" > 0)
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_commission_settlements_garage_active"
      ON "commission_settlements_garage" ("case_id", "commission_type", "source")
      WHERE "is_deleted" = false
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_commission_settlements_garage_batch"
      ON "commission_settlements_garage" ("batch_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "commission_settlements_garage"`,
    );
  }
}
