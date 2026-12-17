import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cấp quyền `garage_customer_care` (chăm sóc khách garage qua Zalo) (read/create/update/delete), sao chép theo role đang có quyền trên `garage`.
 * down() xóa đúng resource mới.
 */
export class SeedCustomerCarePermissions20261205130300 implements MigrationInterface {
  name = 'SeedCustomerCarePermissions20261205130300';

  private readonly source = 'garage';
  private readonly target = 'garage_customer_care';
  private readonly actions = ['read', 'create', 'update', 'delete'];

  public async up(queryRunner: QueryRunner): Promise<void> {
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
      [this.source, this.target, this.actions],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "rbac_permissions" WHERE "resource" = 'garage_customer_care'`,
    );
  }
}
