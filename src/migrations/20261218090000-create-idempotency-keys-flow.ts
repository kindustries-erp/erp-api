import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'idempotency_keys_flow';

/**
 * Khóa chống ghi trùng của các lệnh flow V2 (header `Idempotency-Key`).
 * Một khóa chỉ có nghĩa trong một `operation`; gửi lại cùng khóa thì trả `result` đã lưu.
 * Dòng ghi trong cùng transaction với lệnh nên lệnh rollback thì khóa cũng không còn.
 */
export class CreateIdempotencyKeysFlow20261218090000 implements MigrationInterface {
  name = 'CreateIdempotencyKeysFlow20261218090000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${TABLE}" (
        "operation" varchar(60) NOT NULL,
        "key" varchar(100) NOT NULL,
        "actor_id" varchar(64),
        "result" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_idempotency_keys_flow" PRIMARY KEY ("operation", "key")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_idempotency_keys_flow_created"
        ON "${TABLE}" ("created_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_idempotency_keys_flow_created"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "${TABLE}"`);
  }
}
