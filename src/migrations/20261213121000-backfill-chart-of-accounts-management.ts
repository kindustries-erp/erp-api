import { MigrationInterface, QueryRunner } from 'typeorm';

const ACCOUNTS = 'chart_of_accounts_management';
const LEGACY = 'erp_chart_of_accounts';

/** Tài khoản mà quy tắc dòng tiền cần nhưng danh mục V1 chưa có. */
const ADDED_ACCOUNTS = [
  { code: '341', name: 'Vay và nợ thuê tài chính', parent: null },
  { code: '3383', name: 'Bảo hiểm xã hội', parent: '338' },
] as const;

/** Mọi cột V1 đang trỏ tới `erp_chart_of_accounts`; còn tham chiếu thì không xóa. */
const LEGACY_REFERENCES = [
  ['erp_journal_entry_lines', 'account_id'],
  ['erp_bank_accounts', 'accounting_account_id'],
  ['erp_cash_books', 'accounting_account_id'],
  ['erp_module_categories', 'default_debit_account_id'],
  ['erp_bank_transactions', 'correspondent_accounting_account_id'],
  ['cashflow_vouchers_management', 'correspondent_accounting_account_id'],
  [LEGACY, 'parent_id'],
] as const;

/**
 * Chép danh mục V1 sang V2 giữ nguyên `id` (7 FK V1 không đổi) và thêm 341, 3383
 * vào cả hai bảng. Chạy lại nhiều lần không nhân đôi.
 */
export class BackfillChartOfAccountsManagement20261213121000 implements MigrationInterface {
  name = 'BackfillChartOfAccountsManagement20261213121000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "${ACCOUNTS}"
        ("id", "account_code", "account_name", "account_type", "is_active",
         "is_deleted", "created_at", "updated_at")
      SELECT "id", "account_code", "account_name", "account_type", "is_active",
             "is_deleted", "created_at", "updated_at"
        FROM "${LEGACY}"
      ON CONFLICT ("id") DO NOTHING
    `);
    // Lượt hai: mọi dòng đã có mặt nên FK cha không phụ thuộc thứ tự chèn.
    await queryRunner.query(`
      UPDATE "${ACCOUNTS}" a
         SET "parent_id" = l."parent_id"
        FROM "${LEGACY}" l
       WHERE l."id" = a."id" AND a."parent_id" IS DISTINCT FROM l."parent_id"
    `);

    for (const account of ADDED_ACCOUNTS) {
      await queryRunner.query(
        `
        INSERT INTO "${ACCOUNTS}"
          ("account_code", "account_name", "account_type", "parent_id", "extra_data")
        SELECT $1::varchar, $2::varchar, 'LIABILITY',
               (SELECT "id" FROM "${ACCOUNTS}" WHERE "account_code" = $3::varchar),
               jsonb_build_object('seededBy', $4::text)
         WHERE NOT EXISTS (SELECT 1 FROM "${ACCOUNTS}" WHERE "account_code" = $1::varchar)
        `,
        [account.code, account.name, account.parent, this.name],
      );
    }
    await queryRunner.query(
      `
      INSERT INTO "${LEGACY}"
        ("id", "account_code", "account_name", "account_type", "parent_id",
         "is_active", "is_deleted")
      SELECT "id", "account_code", "account_name", "account_type", "parent_id",
             "is_active", "is_deleted"
        FROM "${ACCOUNTS}"
       WHERE "extra_data" ->> 'seededBy' = $1
      ON CONFLICT ("id") DO NOTHING
      `,
      [this.name],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const unreferenced = LEGACY_REFERENCES.map(
      ([table, column]) =>
        `NOT EXISTS (SELECT 1 FROM "${table}" r WHERE r."${column}" = l."id")`,
    ).join(' AND ');
    await queryRunner.query(
      `
      DELETE FROM "${LEGACY}" l
       WHERE l."id" IN (SELECT "id" FROM "${ACCOUNTS}" WHERE "extra_data" ->> 'seededBy' = $1)
         AND ${unreferenced}
      `,
      [this.name],
    );
    await queryRunner.query(`DELETE FROM "${ACCOUNTS}"`);
  }
}
