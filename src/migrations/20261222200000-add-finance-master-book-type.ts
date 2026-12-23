import { MigrationInterface, QueryRunner } from 'typeorm';

const MARK = 'migration:AddFinanceMasterBookType20261222200000';
const MASTER_TABLES = ['finance_bank_accounts', 'finance_cash_books'];

/**
 * Loại sổ của sổ quỹ / TK ngân hàng: `FINANCIAL` (Sổ tài chính, Y=1) hoặc `MANAGEMENT`
 * (Sổ quản trị, Y=0). Vế tiền của bút toán dòng tiền lấy Y theo cột này.
 *
 * Tạo TK trung gian `1388` "Chuyển giữa sổ" (cha `138`) nếu chưa có và bật tách theo chi nhánh
 * và hóa đơn: bút toán lệch Y giữa vế tiền và vế công nợ được cân qua tài khoản này.
 * Tài khoản do migration tạo được đánh dấu `extra_data.createdBy` để `down` chỉ gỡ đúng chúng.
 */
export class AddFinanceMasterBookType20261222200000 implements MigrationInterface {
  name = 'AddFinanceMasterBookType20261222200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of MASTER_TABLES) {
      await queryRunner.query(`
        ALTER TABLE "${table}"
          ADD COLUMN IF NOT EXISTS "book_type" varchar(20) NOT NULL DEFAULT 'FINANCIAL'
      `);
      await queryRunner.query(`
        ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "CHK_${table}_book_type"
      `);
      await queryRunner.query(`
        ALTER TABLE "${table}"
          ADD CONSTRAINT "CHK_${table}_book_type"
          CHECK ("book_type" IN ('FINANCIAL', 'MANAGEMENT'))
      `);
    }

    await this.ensureAccount(queryRunner, '138', 'Phải thu khác', null, false);
    await this.ensureAccount(
      queryRunner,
      '1388',
      'Chuyển giữa sổ',
      '138',
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ legacy }]: { legacy: string | null }[] = await queryRunner.query(
      `SELECT to_regclass('erp_chart_of_accounts')::text AS legacy`,
    );
    for (const code of ['1388', '138']) {
      const ids: { id: string }[] = await queryRunner.query(
        `
        WITH removed AS (
        DELETE FROM "chart_of_accounts_management" a
         WHERE a."account_code" = $1
           AND a."extra_data"->>'createdBy' = $2
           AND NOT EXISTS (SELECT 1 FROM "chart_of_accounts_management" c
                            WHERE c."parent_id" = a."id" OR c."base_account_id" = a."id")
           AND NOT EXISTS (SELECT 1 FROM "journal_entry_lines_finance" l
                            WHERE l."account_id" = a."id")
        RETURNING a."id"
        )
        SELECT id FROM removed
        `,
        [code, MARK],
      );
      if (legacy && ids.length) {
        await queryRunner.query(
          `DELETE FROM erp_chart_of_accounts WHERE id = ANY($1::uuid[])`,
          [ids.map((r) => r.id)],
        );
      }
    }
    for (const table of MASTER_TABLES) {
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "CHK_${table}_book_type"`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP COLUMN IF EXISTS "book_type"`,
      );
    }
  }

  /** Tạo tài khoản nếu mã chưa có; đã có thì chỉ bật tách khi được yêu cầu, không đổi tên. */
  private async ensureAccount(
    queryRunner: QueryRunner,
    code: string,
    name: string,
    parentCode: string | null,
    split: boolean,
  ): Promise<void> {
    const found: { id: string }[] = await queryRunner.query(
      `SELECT id FROM "chart_of_accounts_management" WHERE "account_code" = $1`,
      [code],
    );
    if (found.length) {
      if (split) {
        await queryRunner.query(
          `UPDATE "chart_of_accounts_management"
              SET "is_split" = true, "is_deleted" = false, "is_active" = true, "updated_at" = now()
            WHERE "id" = $1 AND "base_account_id" IS NULL`,
          [found[0].id],
        );
      }
      return;
    }
    const [row]: { id: string; parent_id: string | null }[] =
      await queryRunner.query(
        `
        INSERT INTO "chart_of_accounts_management"
          ("account_code", "account_name", "account_type", "parent_id", "is_split", "extra_data")
        VALUES ($1, $2, 'ASSET',
                (SELECT id FROM "chart_of_accounts_management"
                  WHERE "account_code" = $3 AND "is_deleted" = false),
                $4, jsonb_build_object('createdBy', $5::text))
        RETURNING id, parent_id
        `,
        [code, name, parentCode, split, MARK],
      );
    // V1 còn FK tới `erp_chart_of_accounts`: soi cùng `id` như LegacyChartOfAccountMirrorService.
    const [{ legacy }]: { legacy: string | null }[] = await queryRunner.query(
      `SELECT to_regclass('erp_chart_of_accounts')::text AS legacy`,
    );
    if (legacy) {
      await queryRunner.query(
        `
        INSERT INTO erp_chart_of_accounts
          (id, account_code, account_name, account_type, parent_id, is_active, is_deleted)
        VALUES ($1, $2, $3, 'ASSET', $4, true, false)
        ON CONFLICT DO NOTHING
        `,
        [row.id, code, name, row.parent_id],
      );
    }
  }
}
