import { MigrationInterface, QueryRunner } from 'typeorm';

const SEEDED = 'CashflowPurposeB0320261222202000';
const RULES = 'posting_rules_finance';
const LINES = 'posting_rule_lines_finance';

/** Quy tắc dòng tiền mới theo mục đích B03: [chiều, mã quy tắc, TK đối ứng]. */
const NEW_RULES: readonly [
  direction: 'IN' | 'OUT',
  code: string,
  account: string,
][] = [
  ['OUT', 'OPERATING:INTEREST_EXPENSE', '635'],
  ['OUT', 'OPERATING:TAX_CIT', '3334'],
  ['OUT', 'OPERATING:TAX_OTHER', '3338'],
  ['OUT', 'INVESTING:LENDING', '1283'],
  ['IN', 'INVESTING:LENDING', '1283'],
  ['OUT', 'INVESTING:INVESTMENT', '228'],
  ['IN', 'INVESTING:INVESTMENT', '228'],
  ['OUT', 'FINANCING:CAPITAL', '4111'],
  ['OUT', 'FINANCING:DIVIDEND_PAID', '3388'],
];

/**
 * Mục đích dòng tiền V2 theo B03-DN (chỉ bảng V2; V1 đóng băng):
 * - `TAX` cũ là thuế GTGT → `TAX_VAT`, kể cả mã quy tắc `OPERATING:TAX` → `OPERATING:TAX_VAT`.
 * - `OTHER/OTHER` → `OPERATING/OTHER` (chỉ tiêu 06/07).
 * - Seed quy tắc cho mục đích mới khi TK đối ứng có trong danh mục; thiếu TK thì bỏ qua và ghi log.
 * Dòng quy tắc giữ nguyên nên bút toán đã ghi không đổi `linesSignature`.
 */
export class CashflowPurposeB0320261222202000 implements MigrationInterface {
  name = SEEDED;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "cashflow_vouchers_management"
         SET "cashflow_purpose" = 'TAX_VAT', "updated_at" = now()
       WHERE "cashflow_purpose" = 'TAX'
    `);
    await queryRunner.query(`
      UPDATE "cashflow_vouchers_management"
         SET "cashflow_classification" = 'OPERATING', "updated_at" = now()
       WHERE "cashflow_classification" = 'OTHER' AND "cashflow_purpose" = 'OTHER'
    `);
    await queryRunner.query(`
      UPDATE "${RULES}" r
         SET "classification_code" = 'OPERATING:TAX_VAT', "updated_at" = now()
       WHERE r."scope" = 'CASHFLOW' AND r."classification_code" = 'OPERATING:TAX'
         AND r."is_deleted" = false
         AND NOT EXISTS (SELECT 1 FROM "${RULES}" x
                          WHERE x."scope" = r."scope" AND x."direction" = r."direction"
                            AND x."classification_code" = 'OPERATING:TAX_VAT'
                            AND x."is_deleted" = false)
    `);

    const skipped: string[] = [];
    for (const [direction, code, accountCode] of NEW_RULES) {
      const accounts: { id: string }[] = await queryRunner.query(
        `SELECT id FROM "chart_of_accounts_management"
          WHERE "account_code" = $1 AND "is_deleted" = false`,
        [accountCode],
      );
      if (!accounts.length) {
        skipped.push(`${direction} ${code} (thiếu TK ${accountCode})`);
        continue;
      }
      const rules: { id: string }[] = await queryRunner.query(
        `
        INSERT INTO "${RULES}" ("scope", "direction", "classification_code", "extra_data")
        SELECT 'CASHFLOW', $1::varchar, $2::varchar, jsonb_build_object('seededBy', $3::text)
         WHERE NOT EXISTS (SELECT 1 FROM "${RULES}"
                            WHERE "scope" = 'CASHFLOW' AND "direction" = $1::varchar
                              AND "classification_code" = $2::varchar AND "is_deleted" = false)
        RETURNING id
        `,
        [direction, code, SEEDED],
      );
      if (!rules.length) continue;
      // Chi: Nợ TK đối ứng / Có tiền. Thu: Nợ tiền / Có TK đối ứng.
      const fixedSide = direction === 'OUT' ? 'DEBIT' : 'CREDIT';
      const moneySide = direction === 'OUT' ? 'CREDIT' : 'DEBIT';
      await queryRunner.query(
        `
        INSERT INTO "${LINES}" ("rule_id", "side", "account_source", "account_id", "amount_base", "sort")
        VALUES ($1::uuid, $2::varchar, 'FIXED', $3::uuid, 'TOTAL', $4::int),
               ($1::uuid, $5::varchar, 'MONEY', NULL, 'TOTAL', $6::int)
        `,
        [
          rules[0].id,
          fixedSide,
          accounts[0].id,
          fixedSide === 'DEBIT' ? 0 : 2,
          moneySide,
          moneySide === 'DEBIT' ? 0 : 2,
        ],
      );
    }
    if (skipped.length) {
      console.log(`${SEEDED}: bỏ qua ${skipped.join('; ')}`);
    }
  }

  /** `OTHER/OTHER` → `OPERATING/OTHER` không đảo được (không phân biệt được dòng vốn là OPERATING). */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "${RULES}" WHERE "extra_data"->>'seededBy' = $1`,
      [SEEDED],
    );
    await queryRunner.query(`
      UPDATE "${RULES}" r
         SET "classification_code" = 'OPERATING:TAX', "updated_at" = now()
       WHERE r."scope" = 'CASHFLOW' AND r."classification_code" = 'OPERATING:TAX_VAT'
         AND r."is_deleted" = false
         AND NOT EXISTS (SELECT 1 FROM "${RULES}" x
                          WHERE x."scope" = r."scope" AND x."direction" = r."direction"
                            AND x."classification_code" = 'OPERATING:TAX'
                            AND x."is_deleted" = false)
    `);
    await queryRunner.query(`
      UPDATE "cashflow_vouchers_management"
         SET "cashflow_purpose" = 'TAX', "updated_at" = now()
       WHERE "cashflow_purpose" = 'TAX_VAT'
    `);
  }
}
