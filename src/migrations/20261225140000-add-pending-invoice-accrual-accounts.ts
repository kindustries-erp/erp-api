import { MigrationInterface, QueryRunner } from 'typeorm';

const MARK = 'migration:AddPendingInvoiceAccrualAccounts20261225140000';
const ACCOUNTS = 'chart_of_accounts_management';
const PROFILE = 'company_profile_management';
const PROFILE_COLUMNS = [
  'purchase_accrual_account_id',
  'sale_accrual_account_id',
] as const;

/**
 * Tài khoản treo khi chờ hóa đơn: `335` (mua, chi phí phải trả) và `3387` (bán, doanh thu chưa thực hiện).
 *
 * - Tạo `335`, `338`, `3387` nếu danh mục chưa có.
 * - `335` và `3387` tách theo chi nhánh và hóa đơn, sinh luôn tài khoản con `<gốc><XX><Y>`. Tài khoản đang có
 *   chi tiết riêng (ví dụ 3351) thì giữ nguyên, kế toán tự bật tách ở tài khoản chi tiết.
 * - Hồ sơ công ty có hai cột chọn tài khoản khác; để trống là dùng 335 / 3387.
 *
 * Phần do migration tạo hoặc bật được đánh dấu trong `extra_data` để `down` chỉ hoàn đúng chúng.
 */
export class AddPendingInvoiceAccrualAccounts20261225140000 implements MigrationInterface {
  name = 'AddPendingInvoiceAccrualAccounts20261225140000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.ensureAccount(queryRunner, '335', 'Chi phí phải trả', null);
    await this.ensureAccount(
      queryRunner,
      '338',
      'Phải trả, phải nộp khác',
      null,
    );
    await this.ensureAccount(
      queryRunner,
      '3387',
      'Doanh thu chưa thực hiện',
      '338',
    );
    await this.split(queryRunner, ['335', '3387']);
    await this.mirrorLegacy(queryRunner);

    for (const column of PROFILE_COLUMNS) {
      await queryRunner.query(
        `ALTER TABLE "${PROFILE}" ADD COLUMN IF NOT EXISTS "${column}" uuid NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "${PROFILE}" DROP CONSTRAINT IF EXISTS "FK_${PROFILE}_${column}"`,
      );
      await queryRunner.query(`
        ALTER TABLE "${PROFILE}"
          ADD CONSTRAINT "FK_${PROFILE}_${column}"
          FOREIGN KEY ("${column}") REFERENCES "${ACCOUNTS}"("id") ON DELETE SET NULL
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const column of PROFILE_COLUMNS) {
      await queryRunner.query(
        `ALTER TABLE "${PROFILE}" DROP CONSTRAINT IF EXISTS "FK_${PROFILE}_${column}"`,
      );
      await queryRunner.query(
        `ALTER TABLE "${PROFILE}" DROP COLUMN IF EXISTS "${column}"`,
      );
    }
    // Tài khoản con trước, tài khoản gốc sau; tài khoản đã có phát sinh thì giữ lại.
    await this.removeCreated(queryRunner, '"base_account_id" IS NOT NULL');
    await queryRunner.query(
      `
      UPDATE "${ACCOUNTS}" a
         SET "is_split" = false, "is_postable" = true,
             "extra_data" = a."extra_data" - 'splitBy', "updated_at" = now()
       WHERE a."extra_data"->>'splitBy' = $1
         AND NOT EXISTS (SELECT 1 FROM "${ACCOUNTS}" c WHERE c."base_account_id" = a."id")
      `,
      [MARK],
    );
    await this.removeCreated(queryRunner, `"account_code" = '3387'`);
    await this.removeCreated(queryRunner, '"base_account_id" IS NULL');
  }

  private async ensureAccount(
    queryRunner: QueryRunner,
    code: string,
    name: string,
    parentCode: string | null,
  ): Promise<void> {
    await queryRunner.query(
      `
      INSERT INTO "${ACCOUNTS}"
        ("account_code", "account_name", "account_type", "parent_id", "extra_data")
      SELECT $1::varchar, $2::varchar, 'LIABILITY',
             (SELECT id FROM "${ACCOUNTS}"
               WHERE "account_code" = $3::varchar AND "is_deleted" = false),
             jsonb_build_object('createdBy', $4::text)
       WHERE NOT EXISTS (SELECT 1 FROM "${ACCOUNTS}" WHERE "account_code" = $1::varchar)
      `,
      [code, name, parentCode, MARK],
    );
  }

  /** Bật tách cho tài khoản lá và sinh tài khoản con cho chi nhánh đang hoạt động đã có mã số. */
  private async split(
    queryRunner: QueryRunner,
    codes: string[],
  ): Promise<void> {
    await queryRunner.query(
      `
      UPDATE "${ACCOUNTS}" a
         SET "is_split" = true, "updated_at" = now(),
             "extra_data" = coalesce(a."extra_data", '{}'::jsonb) || jsonb_build_object('splitBy', $2::text)
       WHERE a."account_code" = ANY($1::varchar[]) AND a."is_split" = false
         AND a."base_account_id" IS NULL AND a."is_deleted" = false
         AND NOT EXISTS (SELECT 1 FROM "${ACCOUNTS}" d
                          WHERE d."parent_id" = a."id" AND d."base_account_id" IS NULL
                            AND d."is_deleted" = false)
      `,
      [codes, MARK],
    );
    await queryRunner.query(
      `
      INSERT INTO "${ACCOUNTS}"
        ("account_code", "account_name", "account_type", "parent_id", "base_account_id",
         "branch_id", "invoice_flag", "is_split", "is_postable", "extra_data")
      SELECT a."account_code" || b."branch_no" || f.flag,
             left(a."account_name", 200) || ' - ' || b."code"
               || CASE WHEN f.flag = 1 THEN ' - Có HĐ' ELSE ' - Không HĐ' END,
             a."account_type", a."id", a."id", b."id", f.flag, false, true,
             jsonb_build_object('createdBy', $2::text)
        FROM "${ACCOUNTS}" a
        CROSS JOIN "branches_management" b
        CROSS JOIN (VALUES (0), (1)) AS f(flag)
       WHERE a."account_code" = ANY($1::varchar[]) AND a."is_split" = true
         AND a."is_deleted" = false
         AND b."is_deleted" = false AND b."is_active" = true
         AND b."branch_no" IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM "${ACCOUNTS}" c
                          WHERE c."account_code" = a."account_code" || b."branch_no" || f.flag)
      `,
      [codes, MARK],
    );
    await queryRunner.query(
      `
      UPDATE "${ACCOUNTS}" a SET "is_postable" = false, "updated_at" = now()
       WHERE a."account_code" = ANY($1::varchar[]) AND a."is_split" = true
         AND EXISTS (SELECT 1 FROM "${ACCOUNTS}" c
                      WHERE c."base_account_id" = a."id" AND c."is_deleted" = false)
      `,
      [codes],
    );
  }

  /** V1 còn FK tới `erp_chart_of_accounts`: soi cùng `id` như LegacyChartOfAccountMirrorService. */
  private async mirrorLegacy(queryRunner: QueryRunner): Promise<void> {
    if (!(await this.hasLegacy(queryRunner))) return;
    // Ba lượt theo tầng cha con để khóa ngoại `parent_id` luôn có sẵn.
    for (const level of [
      '"parent_id" IS NULL',
      '"parent_id" IS NOT NULL AND "base_account_id" IS NULL',
      '"base_account_id" IS NOT NULL',
    ]) {
      await queryRunner.query(
        `
        INSERT INTO erp_chart_of_accounts
          (id, account_code, account_name, account_type, parent_id, is_active, is_deleted)
        SELECT id, account_code, account_name, account_type, parent_id, true, false
          FROM "${ACCOUNTS}"
         WHERE "extra_data"->>'createdBy' = $1 AND ${level}
        ON CONFLICT DO NOTHING
        `,
        [MARK],
      );
    }
  }

  private async removeCreated(
    queryRunner: QueryRunner,
    where: string,
  ): Promise<void> {
    const rows: { id: string }[] = await queryRunner.query(
      `
      WITH removed AS (
        DELETE FROM "${ACCOUNTS}" a
         WHERE a."extra_data"->>'createdBy' = $1 AND a.${where}
           AND NOT EXISTS (SELECT 1 FROM "${ACCOUNTS}" c
                            WHERE c."parent_id" = a."id" OR c."base_account_id" = a."id")
           AND NOT EXISTS (SELECT 1 FROM "journal_entry_lines_finance" l
                            WHERE l."account_id" = a."id")
        RETURNING a."id"
      )
      SELECT id FROM removed
      `,
      [MARK],
    );
    if (rows?.length && (await this.hasLegacy(queryRunner))) {
      await queryRunner.query(
        `DELETE FROM erp_chart_of_accounts WHERE id = ANY($1::uuid[])`,
        [rows.map((r) => r.id)],
      );
    }
  }

  private async hasLegacy(queryRunner: QueryRunner): Promise<boolean> {
    const rows: { legacy: string | null }[] = await queryRunner.query(
      `SELECT to_regclass('erp_chart_of_accounts')::text AS legacy`,
    );
    return !!rows?.[0]?.legacy;
  }
}
