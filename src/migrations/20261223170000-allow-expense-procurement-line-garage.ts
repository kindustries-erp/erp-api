import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Mua hàng Garage thêm loại dòng `EXPENSE` (mua về dùng ngay, không qua kho) bên cạnh
 * `GOODS` và `SERVICE`. Chỉ mở CHECK của bảng dòng đề nghị mua và dòng đơn mua Garage;
 * bảng họ ERP không đổi.
 */
const TABLES: Array<[table: string, constraint: string]> = [
  ['proc_request_lines_garage', 'CHK_garage_proc_request_lines_type'],
  ['proc_order_lines_garage', 'CHK_garage_proc_order_lines_type'],
];

export class AllowExpenseProcurementLineGarage20261223170000 implements MigrationInterface {
  name = 'AllowExpenseProcurementLineGarage20261223170000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, constraint] of TABLES) {
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "${constraint}"`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${constraint}" CHECK ("line_type" IN ('GOODS','SERVICE','EXPENSE'))`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table, constraint] of TABLES) {
      const [{ count }] = (await queryRunner.query(
        `SELECT count(*)::int AS count FROM "${table}" WHERE "line_type" = 'EXPENSE'`,
      )) as [{ count: number }];
      if (count > 0) {
        throw new Error(
          `${table} còn ${count} dòng EXPENSE, không thu hẹp CHECK được`,
        );
      }
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "${constraint}"`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${constraint}" CHECK ("line_type" IN ('GOODS','SERVICE'))`,
      );
    }
  }
}
