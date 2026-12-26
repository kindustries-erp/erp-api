import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Xác nhận của người dùng: một dòng tiền vào đúng là tiền của khách (hoặc bảo hiểm) trả cho phiếu dịch vụ.
 * Chỉ là ghi nhận đối chiếu, không tham gia tính công nợ, phiếu thu hay cấn trừ. Bảng mới, không backfill.
 */
export class CreateDebtDiagnosisConfirmationsGarage20261224100000 implements MigrationInterface {
  name = 'CreateDebtDiagnosisConfirmationsGarage20261224100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "debt_diagnosis_confirmations_garage" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        "case_id" uuid NOT NULL,
        "party_type" varchar(20) NOT NULL,
        "management_id" uuid NOT NULL,
        "confirmed_by" varchar(64),
        "confirmed_by_name" varchar(255),
        "removed_by" varchar(64),
        CONSTRAINT "PK_debt_diagnosis_confirmations_garage" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_debt_diagnosis_confirmations_garage_party"
          CHECK ("party_type" IN ('CUSTOMER', 'INSURER')),
        CONSTRAINT "FK_debt_diagnosis_confirmations_garage_case" FOREIGN KEY ("case_id")
          REFERENCES "cases_garage"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_debt_diagnosis_confirmations_garage_management" FOREIGN KEY ("management_id")
          REFERENCES "cashflow_vouchers_management"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_debt_diagnosis_confirmations_garage_active"
         ON "debt_diagnosis_confirmations_garage" ("case_id", "management_id") WHERE "is_deleted" = false`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_debt_diagnosis_confirmations_garage_management"
         ON "debt_diagnosis_confirmations_garage" ("management_id") WHERE "is_deleted" = false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "debt_diagnosis_confirmations_garage"`,
    );
  }
}
