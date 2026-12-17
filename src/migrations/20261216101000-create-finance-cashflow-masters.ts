import { MigrationInterface, QueryRunner } from 'typeorm';

/** [bảng V1, bảng V2] của danh mục sao kê. Thứ tự: bảng cha trước bảng con. */
const MASTERS: ReadonlyArray<readonly [string, string]> = [
  ['erp_bank_accounts', 'finance_bank_accounts'],
  ['erp_cash_books', 'finance_cash_books'],
  ['erp_bank_account_balances', 'finance_bank_account_balances'],
  ['erp_cash_book_balances', 'finance_cash_book_balances'],
  ['erp_bank_statement_files', 'finance_statement_files'],
];

/**
 * Danh mục sao kê riêng của V2: ngân hàng, sổ quỹ, số dư đầu kỳ, file sao kê.
 * Sao cấu trúc từ bảng V1 rồi chép dữ liệu một lần, giữ nguyên id (`cashflow_vouchers_management`
 * đang trỏ FK vào các id này, nên không thể để trống). Sau đó trỏ lại FK của V2:
 *  - `cashflow_vouchers_management.bank_account_id/cash_book_id` sang bảng `finance_*`;
 *  - `cashflow_invoice_links.invoice_id` sang `finance_invoices` bằng NOT VALID: dòng cũ chưa có hóa đơn
 *    V2 vẫn giữ được, dòng mới bị ép FK. `VALIDATE CONSTRAINT` chạy sau khi migrate hóa đơn.
 * Bảng V1 giữ nguyên, không bị sửa hay xóa.
 */
export class CreateFinanceCashflowMasters20261216101000 implements MigrationInterface {
  name = 'CreateFinanceCashflowMasters20261216101000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [from, to] of MASTERS) {
      await queryRunner.query(
        `CREATE TABLE IF NOT EXISTS "${to}"
           (LIKE "${from}" INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`,
      );
      await queryRunner.query(
        `ALTER TABLE "${to}" ADD CONSTRAINT "PK_${to}" PRIMARY KEY ("id")`,
      );
    }

    await queryRunner.query(
      `ALTER TABLE "finance_bank_accounts"
         ADD CONSTRAINT "FK_finance_bank_accounts_branch"
           FOREIGN KEY ("branch_id") REFERENCES "branches_management"("id"),
         ADD CONSTRAINT "FK_finance_bank_accounts_accounting"
           FOREIGN KEY ("accounting_account_id") REFERENCES "erp_chart_of_accounts"("id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "finance_cash_books"
         ADD CONSTRAINT "FK_finance_cash_books_branch"
           FOREIGN KEY ("branch_id") REFERENCES "branches_management"("id"),
         ADD CONSTRAINT "FK_finance_cash_books_accounting"
           FOREIGN KEY ("accounting_account_id") REFERENCES "erp_chart_of_accounts"("id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "finance_bank_account_balances"
         ADD CONSTRAINT "FK_finance_bank_account_balances_account"
           FOREIGN KEY ("bank_account_id") REFERENCES "finance_bank_accounts"("id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "finance_cash_book_balances"
         ADD CONSTRAINT "FK_finance_cash_book_balances_book"
           FOREIGN KEY ("cash_book_id") REFERENCES "finance_cash_books"("id")`,
    );
    for (const [column, suffix] of [
      ['bank_account_id', 'bank_account'],
      ['branch_id', 'branch'],
      ['cash_book_id', 'cash_book'],
    ]) {
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "IDX_finance_statement_files_${suffix}"
           ON "finance_statement_files" ("${column}")`,
      );
    }

    for (const [from, to] of MASTERS) {
      await queryRunner.query(
        `INSERT INTO "${to}" SELECT * FROM "${from}" ON CONFLICT ("id") DO NOTHING`,
      );
    }

    await queryRunner.query(
      `ALTER TABLE "cashflow_vouchers_management"
         DROP CONSTRAINT IF EXISTS "FK_cashflow_vouchers_management_bank_account_id",
         DROP CONSTRAINT IF EXISTS "FK_cashflow_vouchers_management_cash_book_id",
         ADD CONSTRAINT "FK_cashflow_vouchers_management_bank_account_id"
           FOREIGN KEY ("bank_account_id") REFERENCES "finance_bank_accounts"("id"),
         ADD CONSTRAINT "FK_cashflow_vouchers_management_cash_book_id"
           FOREIGN KEY ("cash_book_id") REFERENCES "finance_cash_books"("id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "cashflow_invoice_links"
         DROP CONSTRAINT IF EXISTS "FK_cashflow_invoice_links_invoice_id",
         ADD CONSTRAINT "FK_cashflow_invoice_links_invoice_id"
           FOREIGN KEY ("invoice_id") REFERENCES "finance_invoices"("id") NOT VALID`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cashflow_invoice_links"
         DROP CONSTRAINT IF EXISTS "FK_cashflow_invoice_links_invoice_id",
         ADD CONSTRAINT "FK_cashflow_invoice_links_invoice_id"
           FOREIGN KEY ("invoice_id") REFERENCES "erp_invoices"("id") NOT VALID`,
    );
    await queryRunner.query(
      `ALTER TABLE "cashflow_vouchers_management"
         DROP CONSTRAINT IF EXISTS "FK_cashflow_vouchers_management_bank_account_id",
         DROP CONSTRAINT IF EXISTS "FK_cashflow_vouchers_management_cash_book_id",
         ADD CONSTRAINT "FK_cashflow_vouchers_management_bank_account_id"
           FOREIGN KEY ("bank_account_id") REFERENCES "erp_bank_accounts"("id") NOT VALID,
         ADD CONSTRAINT "FK_cashflow_vouchers_management_cash_book_id"
           FOREIGN KEY ("cash_book_id") REFERENCES "erp_cash_books"("id") NOT VALID`,
    );
    for (const [, to] of [...MASTERS].reverse()) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${to}"`);
    }
  }
}
