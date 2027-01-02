import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'branch_units_management';

/**
 * Chi nhánh của từng nhóm đơn vị trên menu (Garage, Đào Trí, Lê Văn Lương), thay cho mã ghi cứng ở web
 * (KINDU-7230). `up` điền sẵn đúng chi nhánh đang dùng nên hành vi không đổi; không có chi nhánh đó thì để trống.
 */
export class CreateBranchUnits20270105100000 implements MigrationInterface {
  name = 'CreateBranchUnits20270105100000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "${TABLE}" (
        "unit_key" varchar(32) PRIMARY KEY,
        "branch_id" uuid NOT NULL REFERENCES "branches_management" ("id"),
        "updated_by" uuid,
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(
      `INSERT INTO "${TABLE}" ("unit_key", "branch_id")
       SELECT 'garage', "id" FROM "branches_management"
        WHERE ("is_garage_default" OR "code" = $1) AND "is_deleted" = false
        ORDER BY "is_garage_default" DESC LIMIT 1`,
      [process.env.GARAGE_DEFAULT_BRANCH_CODE?.trim() || 'PQ'],
    );
    await q.query(
      `INSERT INTO "${TABLE}" ("unit_key", "branch_id")
       SELECT u."key", b."id"
         FROM (VALUES ('dao-tri', 'ĐT'), ('le-van-luong', 'LVL')) AS u ("key", "code")
         JOIN "branches_management" b ON b."code" = u."code" AND b."is_deleted" = false`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    // `is_garage_default` vẫn được ghi song song nên bản code cũ chạy lại được ngay.
    await q.query(`DROP TABLE "${TABLE}"`);
  }
}
