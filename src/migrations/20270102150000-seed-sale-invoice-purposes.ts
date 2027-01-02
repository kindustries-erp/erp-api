import { MigrationInterface, QueryRunner } from 'typeorm';

const SEEDED = 'SeedSaleInvoicePurposes20270102150000';
const CATEGORIES = 'categories_management';
const RULES = 'posting_rules_finance';
const LINES = 'posting_rule_lines_finance';
const ACCOUNTS = 'chart_of_accounts_management';

/** Mục đích hóa đơn bán: mã, tên, tên tiếng Anh, tài khoản doanh thu. */
export const SALE_PURPOSES: readonly {
  code: string;
  name: string;
  nameEn: string;
  account: string;
}[] = [
  {
    code: 'SALE_SERVICE',
    name: 'Doanh thu sửa chữa, dịch vụ',
    nameEn: 'Repair and service revenue',
    account: '5113',
  },
  {
    code: 'SALE_GOODS',
    name: 'Doanh thu bán phụ tùng, hàng hóa',
    nameEn: 'Parts and goods revenue',
    account: '5111',
  },
  {
    code: 'SALE_VEHICLE',
    name: 'Doanh thu bán xe',
    nameEn: 'Vehicle sales revenue',
    account: '5111',
  },
  {
    code: 'SALE_OTHER_INCOME',
    name: 'Thanh lý, thu nhập khác',
    nameEn: 'Disposal and other income',
    account: '711',
  },
];

/**
 * Hóa đơn bán trước đây không có mục đích nào để chọn. Thêm bốn mục đích và quy tắc hạch toán của từng mục:
 * chép các vế của quy tắc mặc định hóa đơn bán, riêng vế Có trước thuế đổi sang tài khoản doanh thu của mục.
 * Không gắn mục đích cho hóa đơn cũ. Chạy lại không tạo trùng; quy tắc kế toán đã khai thì giữ nguyên.
 */
export class SeedSaleInvoicePurposes20270102150000 implements MigrationInterface {
  name = SEEDED;

  public async up(queryRunner: QueryRunner): Promise<void> {
    const skipped: string[] = [];
    for (const { code, name, nameEn, account } of SALE_PURPOSES) {
      await queryRunner.query(
        `
        INSERT INTO "${CATEGORIES}" ("code", "name", "name_en", "module_key", "is_active", "is_deleted")
        SELECT $1::varchar, $2::varchar, $3::varchar, 'INVOICE', true, false
         WHERE NOT EXISTS (SELECT 1 FROM "${CATEGORIES}"
                            WHERE "code" = $1::varchar AND "module_key" = 'INVOICE')
        `,
        [code, name, nameEn],
      );
      const rules = (await queryRunner.query(
        `
        INSERT INTO "${RULES}" ("scope", "direction", "classification_code", "extra_data")
        SELECT 'INVOICE', 'OUT', $1::varchar, jsonb_build_object('seededBy', $2::text)
         WHERE EXISTS (SELECT 1 FROM "${ACCOUNTS}"
                        WHERE "account_code" = $3 AND "is_deleted" = false)
           AND EXISTS (SELECT 1 FROM "${RULES}"
                        WHERE "scope" = 'INVOICE' AND "direction" = 'OUT'
                          AND "classification_code" = '*' AND "is_deleted" = false)
           AND NOT EXISTS (SELECT 1 FROM "${RULES}"
                            WHERE "scope" = 'INVOICE' AND "direction" = 'OUT'
                              AND "classification_code" = $1::varchar AND "is_deleted" = false)
        RETURNING id
        `,
        [code, SEEDED, account],
      )) as { id: string }[];
      if (!rules.length) {
        skipped.push(code);
        continue;
      }
      await queryRunner.query(
        `
        INSERT INTO "${LINES}" ("rule_id", "side", "account_source", "account_id", "amount_base", "sort")
        SELECT $1::uuid, l."side",
               CASE WHEN x."revenue" THEN 'FIXED' ELSE l."account_source" END,
               CASE WHEN x."revenue" THEN a."id" ELSE l."account_id" END,
               l."amount_base", l."sort"
          FROM "${RULES}" r
          JOIN "${LINES}" l ON l."rule_id" = r."id"
          JOIN "${ACCOUNTS}" a ON a."account_code" = $2 AND a."is_deleted" = false
         CROSS JOIN LATERAL (SELECT l."side" = 'CREDIT' AND l."amount_base" <> 'VAT' AS "revenue") x
         WHERE r."scope" = 'INVOICE' AND r."direction" = 'OUT'
           AND r."classification_code" = '*' AND r."is_deleted" = false
        `,
        [rules[0].id, account],
      );
    }
    if (skipped.length) {
      console.log(
        `${SEEDED}: không thêm quy tắc cho ${skipped.join(', ')} (đã có, hoặc thiếu tài khoản hay quy tắc mặc định)`,
      );
    }
  }

  /** Mục đích đã gắn cho hóa đơn thì giữ lại cùng quy tắc, không làm mất phân loại của người dùng. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = SALE_PURPOSES.map((p) => p.code);
    const removed = (await queryRunner.query(
      `
      WITH gone AS (
        DELETE FROM "${CATEGORIES}" c
         WHERE c."module_key" = 'INVOICE' AND c."code" = ANY($1::text[])
           AND NOT EXISTS (SELECT 1 FROM "finance_invoices" i WHERE i."category_id" = c."id")
        RETURNING c."code")
      SELECT "code" FROM gone
      `,
      [codes],
    )) as { code: string }[];
    await queryRunner.query(
      `DELETE FROM "${RULES}"
        WHERE "extra_data" ->> 'seededBy' = $1 AND "classification_code" = ANY($2::text[])`,
      [SEEDED, removed.map((r) => r.code)],
    );
  }
}
