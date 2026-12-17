import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thêm cột hồ sơ cục bộ và `link-override-core` (`source_snapshot`, `overrides`) vào `users_management`.
 * Giúp user tự sửa thông tin cá nhân mà không ghi đè ngược sang `employees_management`.
 */
export class AddProfileLinkOverrideUsersManagement20261129123000 implements MigrationInterface {
  name = 'AddProfileLinkOverrideUsersManagement20261129123000';

  private static readonly COLUMNS: ReadonlyArray<[string, string]> = [
    ['full_name', 'varchar(100)'],
    ['phone', 'varchar(20)'],
    ['department', 'varchar(255)'],
    ['notes', 'text'],
    ['source_snapshot', "jsonb NOT NULL DEFAULT '{}'"],
    ['overrides', "jsonb NOT NULL DEFAULT '{}'"],
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [
      col,
      type,
    ] of AddProfileLinkOverrideUsersManagement20261129123000.COLUMNS) {
      await queryRunner.query(
        `ALTER TABLE "users_management" ADD COLUMN IF NOT EXISTS "${col}" ${type}`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [
      col,
    ] of AddProfileLinkOverrideUsersManagement20261129123000.COLUMNS) {
      await queryRunner.query(
        `ALTER TABLE "users_management" DROP COLUMN IF EXISTS "${col}"`,
      );
    }
  }
}
