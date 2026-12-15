import { MigrationInterface, QueryRunner } from 'typeorm';

const SOURCE = 'accounting_configs';
const TARGET = 'journal_entries';

/** Quyền đang có trên `accounting_configs` → quyền tương ứng trên nhật ký chung. */
const GRANTS: [from: string, to: string][] = [
  ['read', 'read'],
  ['create', 'create'],
  ['update', 'update'],
  ['update', 'approve'],
  ['update', 'reject'],
  ['delete', 'delete'],
  ...['*', 'manage'].flatMap((from) =>
    ['read', 'create', 'update', 'approve', 'reject', 'delete'].map(
      (to): [string, string] => [from, to],
    ),
  ),
];

export class SeedJournalEntriesPermissions20261214133000 implements MigrationInterface {
  name = 'SeedJournalEntriesPermissions20261214133000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `
      INSERT INTO "rbac_permissions" (
        "id", "role_id", "resource", "action", "conditions", "created_at", "updated_at"
      )
      SELECT DISTINCT ON (p."role_id", g."to")
        uuid_generate_v4(), p."role_id", $2::varchar, g."to", p."conditions", now(), now()
      FROM "rbac_permissions" p
      JOIN unnest($3::varchar[], $4::varchar[]) AS g("from", "to") ON g."from" = p."action"
      WHERE p."resource" = $1::varchar
        AND NOT EXISTS (
          SELECT 1 FROM "rbac_permissions" t
          WHERE t."role_id" = p."role_id" AND t."resource" = $2::varchar AND t."action" = g."to"
        )
      `,
      [SOURCE, TARGET, GRANTS.map((g) => g[0]), GRANTS.map((g) => g[1])],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "rbac_permissions" WHERE "resource" = $1`,
      [TARGET],
    );
  }
}
