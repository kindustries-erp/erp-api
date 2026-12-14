import { MigrationInterface, QueryRunner } from 'typeorm';

const ACCOUNTS = 'chart_of_accounts_management';
const RULES = 'account_classification_rules';

type Rule = [
  scope: 'INVOICE' | 'CASHFLOW',
  direction: 'IN' | 'OUT',
  code: string,
  debit: string | null,
  credit: string | null,
  vat: string | null,
];

/** Hóa đơn mua: Nợ theo phân loại (khớp map autopost V1), Có 331, thuế 1331. `*` = chưa phân loại. */
const PURCHASE_DEBIT: Record<string, string> = {
  VF_PARTS: '1561',
  COMMERCIAL_VEHICLES: '1562',
  OEM_OTHER_PARTS: '1563',
  WORKSHOP_CONSUMABLES: '152',
  GARAGE_SUBCONTRACT: '632',
  GARAGE_TOOLS_EQUIPMENT: '153',
  OFFICE_IT_FACILITIES: '153',
  OPEX_LOGISTICS: '6427',
  OPEX_SECURITY_CLEANING: '6427',
  OPEX_BANK_FEES: '635',
  OPEX_ADMIN: '6422',
  OPEX_LEGAL_CONSULTING: '6427',
  OPEX_IT_SOFTWARE: '6427',
  OPEX_MARKETING: '6428',
  '*': 'T0003',
};

/** Dòng tiền chỉ lưu vế đối ứng: thu thì ghi vào Có, chi thì ghi vào Nợ. */
const RECEIPTS: Record<string, string> = {
  'OPERATING:CUSTOMER_PAYMENT': '131',
  'OPERATING:INSURANCE_CLAIM': '131',
  'OPERATING:ADVANCE': '141',
  'INVESTING:INTEREST_INCOME': '515',
  'INVESTING:ASSET_DISPOSAL': '711',
  'FINANCING:LOAN': '341',
  'FINANCING:CAPITAL': '4111',
};

const PAYMENTS: Record<string, string> = {
  'OPERATING:SUPPLIER_PAYMENT': '331',
  'OPERATING:SALARY': '334',
  'OPERATING:TAX': '333',
  'OPERATING:SOCIAL_INSURANCE': '3383',
  'OPERATING:BANK_FEE': '635',
  'OPERATING:RENT': '6427',
  'OPERATING:OPEX': '6428',
  'OPERATING:ADVANCE': '141',
  'OPERATING:REFUND': '131',
  'INVESTING:ASSET_PURCHASE': '211',
  'FINANCING:LOAN': '341',
};

const SEED: Rule[] = [
  ...Object.entries(PURCHASE_DEBIT).map(
    ([code, debit]): Rule => ['INVOICE', 'IN', code, debit, '331', '1331'],
  ),
  ['INVOICE', 'OUT', '*', '131', '511', '3331'],
  ...Object.entries(RECEIPTS).map(
    ([code, credit]): Rule => ['CASHFLOW', 'IN', code, null, credit, null],
  ),
  ...Object.entries(PAYMENTS).map(
    ([code, debit]): Rule => ['CASHFLOW', 'OUT', code, debit, null, null],
  ),
];

/**
 * Seed quy tắc mặc định, tra tài khoản theo mã. DB thiếu một mã của quy tắc thì bỏ
 * cả quy tắc đó (không seed quy tắc khuyết vế).
 */
export class SeedAccountClassificationRules20261213122000 implements MigrationInterface {
  name = 'SeedAccountClassificationRules20261213122000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const rule of SEED) {
      await queryRunner.query(
        `
        INSERT INTO "${RULES}"
          ("scope", "direction", "classification_code",
           "debit_account_id", "credit_account_id", "vat_account_id", "extra_data")
        SELECT $1::varchar, $2::varchar, $3::varchar, d."id", c."id", v."id",
               jsonb_build_object('seededBy', $7::text)
          FROM (SELECT 1) one
          LEFT JOIN "${ACCOUNTS}" d ON d."account_code" = $4::varchar AND d."is_deleted" = false
          LEFT JOIN "${ACCOUNTS}" c ON c."account_code" = $5::varchar AND c."is_deleted" = false
          LEFT JOIN "${ACCOUNTS}" v ON v."account_code" = $6::varchar AND v."is_deleted" = false
         WHERE ($4::varchar IS NULL OR d."id" IS NOT NULL)
           AND ($5::varchar IS NULL OR c."id" IS NOT NULL)
           AND ($6::varchar IS NULL OR v."id" IS NOT NULL)
        ON CONFLICT ("scope", "direction", "classification_code") WHERE "is_deleted" = false
        DO NOTHING
        `,
        [...rule, this.name],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "${RULES}" WHERE "extra_data" ->> 'seededBy' = $1`,
      [this.name],
    );
  }
}
