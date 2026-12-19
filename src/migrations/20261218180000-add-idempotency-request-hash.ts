import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Dấu nội dung lệnh (sha256) của khóa chống ghi trùng: cùng khóa mà khác nội dung thì từ chối
 * thay vì trả kết quả của lệnh cũ.
 */
export class AddIdempotencyRequestHash20261218180000 implements MigrationInterface {
  name = 'AddIdempotencyRequestHash20261218180000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "idempotency_keys_flow"
        ADD COLUMN IF NOT EXISTS "request_hash" varchar(64) NOT NULL DEFAULT ''
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "idempotency_keys_flow" DROP COLUMN IF EXISTS "request_hash"
    `);
  }
}
