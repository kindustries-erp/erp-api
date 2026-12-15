import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD = 'account_classification_rules';
const RULES = 'posting_rules_finance';
const LINES = 'posting_rule_lines_finance';
const ACCOUNTS = 'chart_of_accounts_management';
const SEEDED = 'SeedPostingRulesFinance20261214132000';

/**
 * Chuyển quy tắc một-Nợ-một-Có sang quy tắc nhiều dòng:
 * - Hóa đơn mua: Nợ (tiền trước thuế) + Nợ thuế / Có (tổng). Hóa đơn bán: Nợ (tổng) / Có (trước thuế) + Có thuế.
 * - Dòng tiền: vế trống là tài khoản tiền của chứng từ.
 * Sau đó tài khoản Nợ gán riêng theo danh mục hóa đơn (V1 ưu tiên hơn map tĩnh) ghi đè dòng Nợ.
 */
export class SeedPostingRulesFinance20261214132000 implements MigrationInterface {
  name = SEEDED;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `
      INSERT INTO "${RULES}"
        ("id", "scope", "direction", "classification_code", "note", "is_active", "extra_data")
      SELECT o."id", o."scope", o."direction", o."classification_code", o."note", o."is_active",
             jsonb_build_object('seededBy', $1::text)
        FROM "${OLD}" o
       WHERE o."is_deleted" = false
         AND NOT EXISTS (
           SELECT 1 FROM "${RULES}" r
            WHERE r."scope" = o."scope" AND r."direction" = o."direction"
              AND r."classification_code" = o."classification_code" AND r."is_deleted" = false)
      ON CONFLICT ("id") DO NOTHING
      `,
      [SEEDED],
    );

    // (sort, side, account_source, account_id, amount_base) theo từng loại quy tắc
    await queryRunner.query(`
      INSERT INTO "${LINES}" ("rule_id", "side", "account_source", "account_id", "amount_base", "sort")
      SELECT r."id", v."side", v."source", v."account_id", v."base", v."sort"
        FROM "${RULES}" r
        JOIN "${OLD}" o ON o."id" = r."id"
       CROSS JOIN LATERAL (VALUES
         (0, 'DEBIT', CASE WHEN o."debit_account_id" IS NULL THEN 'MONEY' ELSE 'FIXED' END,
             o."debit_account_id",
             CASE WHEN r."scope" = 'INVOICE' AND r."direction" = 'IN' THEN 'PRE_VAT' ELSE 'TOTAL' END,
             true),
         (1, 'DEBIT', 'FIXED', o."vat_account_id", 'VAT',
             r."scope" = 'INVOICE' AND r."direction" = 'IN' AND o."vat_account_id" IS NOT NULL),
         (2, 'CREDIT', CASE WHEN o."credit_account_id" IS NULL THEN 'MONEY' ELSE 'FIXED' END,
             o."credit_account_id",
             CASE WHEN r."scope" = 'INVOICE' AND r."direction" = 'OUT' THEN 'PRE_VAT' ELSE 'TOTAL' END,
             true),
         (3, 'CREDIT', 'FIXED', o."vat_account_id", 'VAT',
             r."scope" = 'INVOICE' AND r."direction" = 'OUT' AND o."vat_account_id" IS NOT NULL)
       ) AS v("sort", "side", "source", "account_id", "base", "used")
       WHERE v."used"
         AND NOT EXISTS (SELECT 1 FROM "${LINES}" l WHERE l."rule_id" = r."id")
    `);

    // Ưu tiên như V1: thuộc tính động của danh mục rồi tới `default_debit_account_id`.
    await queryRunner.query(`
      UPDATE "${LINES}" l
         SET "account_id" = x."account_id"
        FROM (
          SELECT r."id" AS "rule_id", a."id" AS "account_id"
            FROM "${RULES}" r
            JOIN "categories_management" c
              ON c."module_key" = 'INVOICE' AND c."code" = r."classification_code"
             AND c."is_deleted" = false
            JOIN "${ACCOUNTS}" a
              ON a."id" = c."default_debit_account_id" AND a."is_deleted" = false
           WHERE r."scope" = 'INVOICE' AND r."direction" = 'IN' AND r."is_deleted" = false
        ) x
       WHERE l."rule_id" = x."rule_id" AND l."side" = 'DEBIT' AND l."amount_base" = 'PRE_VAT'
    `);
    await this.applyAttributeOverrides(queryRunner);

    const [counts] = (await queryRunner.query(`
      SELECT (SELECT count(*)::int FROM "${RULES}" WHERE "is_deleted" = false) AS "rules",
             (SELECT count(*)::int FROM "${LINES}") AS "lines"
    `)) as { rules: number; lines: number }[];
    console.log(`${SEEDED}: ${counts.rules} quy tắc, ${counts.lines} dòng`);
  }

  /** Lựa chọn của thuộc tính `category` có ghi mã tài khoản (`accountCode` hoặc `[TK 6427]` trong nhãn). */
  private async applyAttributeOverrides(
    queryRunner: QueryRunner,
  ): Promise<void> {
    const options = (await queryRunner.query(`
      SELECT o.value ->> 'value' AS "code",
             coalesce(
               nullif(trim(o.value ->> 'accountCode'), ''),
               substring(coalesce(o.value ->> 'label', o.value -> 'labels' ->> 'vi',
                                  o.value -> 'labels' ->> 'en')
                         from '\\[(?:TK\\s*)?([0-9A-Z]+)\\]')
             ) AS "accountCode"
        FROM "erp_module_attribute_defs" d
       CROSS JOIN LATERAL jsonb_array_elements(
             CASE WHEN jsonb_typeof(d."options"::jsonb) = 'array'
                  THEN d."options"::jsonb ELSE '[]'::jsonb END) AS o(value)
       WHERE d."code" = 'category' AND d."is_deleted" = false
    `)) as { code: string | null; accountCode: string | null }[];

    for (const option of options) {
      if (!option.code || !option.accountCode) continue;
      await queryRunner.query(
        `
        UPDATE "${LINES}" l
           SET "account_id" = a."id"
          FROM "${RULES}" r, "${ACCOUNTS}" a
         WHERE l."rule_id" = r."id" AND l."side" = 'DEBIT' AND l."amount_base" = 'PRE_VAT'
           AND r."scope" = 'INVOICE' AND r."direction" = 'IN' AND r."is_deleted" = false
           AND r."classification_code" = $1
           AND a."account_code" = $2 AND a."is_deleted" = false
        `,
        [option.code, option.accountCode],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "${RULES}" WHERE "extra_data" ->> 'seededBy' = $1`,
      [SEEDED],
    );
  }
}
