import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cấp quyền cho resource phiếu tiếp nhận xe, sao chép theo role đang có quyền trên `garage` (vụ việc garage):
 * - `garage_vehicle_receptions`: read/create/update/delete.
 * - `garage_vehicle_check_templates`: chỉ `read` (để lập phiếu). Quyền `update` (sửa Setting) không cấp sẵn:
 *   admin gán có chủ đích cho quản lý xưởng; role `*` vẫn làm được.
 * down() xóa đúng hai resource mới.
 */
export class SeedVehicleReceptionPermissions20261203160200 implements MigrationInterface {
  name = 'SeedVehicleReceptionPermissions20261203160200';

  private readonly source = 'garage';
  private readonly grants: Array<[string, string[]]> = [
    ['garage_vehicle_receptions', ['read', 'create', 'update', 'delete']],
    ['garage_vehicle_check_templates', ['read']],
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [target, actions] of this.grants) {
      await queryRunner.query(
        `
        INSERT INTO "rbac_permissions" (
          "id", "role_id", "resource", "action", "conditions", "created_at", "updated_at"
        )
        SELECT uuid_generate_v4(), p."role_id", CAST($2 AS varchar), p."action", p."conditions", now(), now()
        FROM "rbac_permissions" p
        WHERE p."resource" = CAST($1 AS varchar)
          AND p."action" = ANY($3::varchar[])
          AND NOT EXISTS (
            SELECT 1 FROM "rbac_permissions" t
            WHERE t."role_id" = p."role_id"
              AND t."resource" = CAST($2 AS varchar)
              AND t."action" = p."action"
          )
        `,
        [this.source, target, actions],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "rbac_permissions" WHERE "resource" IN ('garage_vehicle_receptions', 'garage_vehicle_check_templates')`,
    );
  }
}
