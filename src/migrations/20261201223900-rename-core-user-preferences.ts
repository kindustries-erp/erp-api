import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `core_user_preferences` -> `user_preferences`: chuẩn hóa tên bảng và PK/index
 * theo quy ước module V2 `src/v2/modules/user-preferences/`.
 */
export class RenameCoreUserPreferences20261201223900 implements MigrationInterface {
  name = 'RenameCoreUserPreferences20261201223900';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE IF EXISTS "core_user_preferences" RENAME TO "user_preferences"`,
    );
    await queryRunner.query(
      `DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'PK_core_user_preferences_id'
        ) THEN
          ALTER TABLE "user_preferences"
            RENAME CONSTRAINT "PK_core_user_preferences_id" TO "PK_user_preferences_id";
        END IF;
      END $$`,
    );
    await queryRunner.query(
      `ALTER INDEX IF EXISTS "IDX_core_user_preferences_user_id" RENAME TO "UQ_user_preferences_user_id"`,
    );
    await queryRunner.query(
      `ALTER INDEX IF EXISTS "IDX_c1c19c73d53b7b7c71e5ede635" RENAME TO "UQ_user_preferences_user_id"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_user_preferences_user_id" ON "user_preferences" ("user_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER INDEX IF EXISTS "UQ_user_preferences_user_id" RENAME TO "IDX_core_user_preferences_user_id"`,
    );
    await queryRunner.query(
      `DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'PK_user_preferences_id'
        ) THEN
          ALTER TABLE "user_preferences"
            RENAME CONSTRAINT "PK_user_preferences_id" TO "PK_core_user_preferences_id";
        END IF;
      END $$`,
    );
    await queryRunner.query(
      `ALTER TABLE IF EXISTS "user_preferences" RENAME TO "core_user_preferences"`,
    );
  }
}
