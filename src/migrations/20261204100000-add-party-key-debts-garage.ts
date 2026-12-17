import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sổ nợ garage: thêm `party_key` để một vụ việc có nhiều khoản cùng loại đối tượng (ví dụ phải trả theo
 * từng NCC gia công). Khóa duy nhất đổi từ `(source_type, source_id, direction, party_type)` sang thêm
 * `party_key`. Dòng hiện có nhận `party_key = ''` (khoản mặc định) nên không trùng, không đổi số tiền.
 * Không chép hay tách dữ liệu ở đây: tách khoản do projector + script đồng bộ lại.
 */
export class AddPartyKeyDebtsGarage20261204100000 implements MigrationInterface {
  name = 'AddPartyKeyDebtsGarage20261204100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "debts_garage" ADD COLUMN IF NOT EXISTS "party_key" character varying(100) NOT NULL DEFAULT ''`,
    );
    await queryRunner.query(
      `ALTER TABLE "debts_garage" DROP CONSTRAINT IF EXISTS "UQ_debts_garage_origin"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_debts_garage_origin"`);
    await queryRunner.query(
      `ALTER TABLE "debts_garage" ADD CONSTRAINT "UQ_debts_garage_origin" UNIQUE ("source_type", "source_id", "direction", "party_type", "party_key")`,
    );
  }

  /** Chỉ lùi được khi chưa có vụ việc nào tách nhiều khoản cùng loại (mọi `party_key` còn rỗng). */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ n }] = (await queryRunner.query(
      `SELECT count(*)::int AS n FROM "debts_garage" WHERE "party_key" <> ''`,
    )) as Array<{ n: number }>;
    if (n > 0) {
      throw new Error(
        `Còn ${n} dòng nợ có party_key: gộp lại trước khi lùi migration`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "debts_garage" DROP CONSTRAINT IF EXISTS "UQ_debts_garage_origin"`,
    );
    await queryRunner.query(
      `ALTER TABLE "debts_garage" ADD CONSTRAINT "UQ_debts_garage_origin" UNIQUE ("source_type", "source_id", "direction", "party_type")`,
    );
    await queryRunner.query(
      `ALTER TABLE "debts_garage" DROP COLUMN IF EXISTS "party_key"`,
    );
  }
}
