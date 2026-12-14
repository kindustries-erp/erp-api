import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD = 'erp_module_categories';
const NEW = 'categories_management';

/** Tên ràng buộc và index: [tên cũ, tên mới]. `IF EXISTS` vì DB tenant có thể đặt tên khác. */
const INDEXES: [string, string][] = [
  ['PK_erp_bom_categories', 'PK_categories_management'],
  [
    'IDX_5901f842c2db8ac739755f6269',
    'UQ_categories_management_module_key_code',
  ],
  [
    'idx_erp_module_categories_semantic_key',
    'IDX_categories_management_semantic_key',
  ],
];
const FK: [string, string] = [
  'FK_0a5653cf4a885abc86855e30b11',
  'FK_categories_management_default_debit_account',
];

/**
 * Đổi tên bảng phân loại dùng chung theo chuẩn tên bảng v2. `id` và các khóa ngoại trỏ vào
 * giữ nguyên. View mang tên cũ (ghi được) cho code chưa đổi; gỡ ở đợt dọn sau.
 */
export class RenameModuleCategories20261214120000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "${OLD}" RENAME TO "${NEW}"`);
    for (const [from, to] of INDEXES) {
      await queryRunner.query(
        `ALTER INDEX IF EXISTS "${from}" RENAME TO "${to}"`,
      );
    }
    await this.renameForeignKey(queryRunner, NEW, FK[0], FK[1]);
    await queryRunner.query(`CREATE VIEW "${OLD}" AS SELECT * FROM "${NEW}"`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP VIEW IF EXISTS "${OLD}"`);
    await this.renameForeignKey(queryRunner, NEW, FK[1], FK[0]);
    for (const [from, to] of INDEXES) {
      await queryRunner.query(
        `ALTER INDEX IF EXISTS "${to}" RENAME TO "${from}"`,
      );
    }
    await queryRunner.query(`ALTER TABLE "${NEW}" RENAME TO "${OLD}"`);
  }

  private async renameForeignKey(
    queryRunner: QueryRunner,
    table: string,
    from: string,
    to: string,
  ): Promise<void> {
    const found = (await queryRunner.query(
      `SELECT 1 FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2`,
      [table, from],
    )) as unknown[];
    if (found.length) {
      await queryRunner.query(
        `ALTER TABLE "${table}" RENAME CONSTRAINT "${from}" TO "${to}"`,
      );
    }
  }
}
