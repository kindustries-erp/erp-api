import { MigrationInterface, QueryRunner } from 'typeorm';

const JOURNAL = 'journal_entries_finance';
const JOURNAL_CHECK = `CHK_${JOURNAL}_source_type`;
const OLD_SOURCES = ['INVOICE', 'BANK', 'CASH', 'MANUAL', 'STOCK_ISSUE'];
const NEW_SOURCES = [
  ...OLD_SOURCES,
  'GOODS_RECEIPT',
  'STOCK_RECEIPT',
  'STOCK_ADJUSTMENT',
  'SERVICE_CASE',
];

/** Hai sổ kho garage: kho thật và kho hóa đơn (kho hóa đơn luôn là hàng có hóa đơn). */
const LEDGERS = [
  { prefix: 'garage_stock', flag: 0 },
  { prefix: 'garage_invoice_stock', flag: 1 },
];
const LEDGER_TABLES = ['balances', 'transactions', 'cost_layers'];

const sourceList = (sources: string[]) =>
  sources.map((source) => `'${source}'`).join(', ');

/**
 * Tồn kho garage tách ngăn có/không hóa đơn (`invoice_flag`), dòng phiếu nhập có `has_invoice`,
 * sổ nhật ký nhận thêm bốn nguồn của kho và phiếu dịch vụ.
 * `down()` gộp hai ngăn về một dòng số dư trước khi bỏ cột; không xóa giao dịch hay bút toán.
 */
export class GarageStockInvoiceFlag20261220190000 implements MigrationInterface {
  name = 'GarageStockInvoiceFlag20261220190000';

  public async up(q: QueryRunner): Promise<void> {
    for (const { prefix, flag } of LEDGERS) {
      for (const suffix of LEDGER_TABLES) {
        const table = `${prefix}_${suffix}`;
        await q.query(
          `ALTER TABLE "${table}" ADD COLUMN "invoice_flag" smallint NOT NULL DEFAULT 0`,
        );
        await q.query(
          `ALTER TABLE "${table}" ADD CONSTRAINT "CHK_${table}_invoice_flag" CHECK ("invoice_flag" IN (0, 1))`,
        );
        if (flag === 1) {
          await q.query(`UPDATE "${table}" SET "invoice_flag" = 1`);
        }
      }
      await this.rebuildUnique(q, `${prefix}_balances`, ', "invoice_flag"');
    }
    await q.query(
      `ALTER TABLE "goods_receipt_lines_garage" ADD COLUMN "has_invoice" boolean NOT NULL DEFAULT true`,
    );
    await this.rebuildSourceCheck(q, NEW_SOURCES, '');
  }

  public async down(q: QueryRunner): Promise<void> {
    await this.rebuildSourceCheck(q, OLD_SOURCES, ' NOT VALID');
    await q.query(
      `ALTER TABLE "goods_receipt_lines_garage" DROP COLUMN "has_invoice"`,
    );
    for (const { prefix } of LEDGERS) {
      const balances = `${prefix}_balances`;
      await this.mergeBuckets(q, balances);
      await this.rebuildUnique(q, balances, '');
      for (const suffix of LEDGER_TABLES) {
        await q.query(
          `ALTER TABLE "${prefix}_${suffix}" DROP COLUMN "invoice_flag"`,
        );
      }
    }
  }

  private async rebuildUnique(
    q: QueryRunner,
    table: string,
    extra: string,
  ): Promise<void> {
    const branch = `ux_${table}_scope_branch_item`;
    const noBranch = `ux_${table}_scope_nobranch_item`;
    await q.query(`DROP INDEX IF EXISTS "${branch}"`);
    await q.query(`DROP INDEX IF EXISTS "${noBranch}"`);
    await q.query(
      `CREATE UNIQUE INDEX "${branch}" ON "${table}" ("ledger_scope", "branch_id", "item_code"${extra}) WHERE "branch_id" IS NOT NULL`,
    );
    await q.query(
      `CREATE UNIQUE INDEX "${noBranch}" ON "${table}" ("ledger_scope", "item_code"${extra}) WHERE "branch_id" IS NULL`,
    );
  }

  /** Cộng ngăn 1 vào ngăn 0 của cùng mã hàng rồi bỏ dòng ngăn 1 đã cộng. */
  private async mergeBuckets(q: QueryRunner, table: string): Promise<void> {
    const same = `a."ledger_scope" = b."ledger_scope" AND a."item_code" = b."item_code"
      AND a."branch_id" IS NOT DISTINCT FROM b."branch_id"
      AND a."invoice_flag" = 0 AND b."invoice_flag" = 1`;
    await q.query(
      `UPDATE "${table}" a SET
         "qty_on_hand" = a."qty_on_hand" + b."qty_on_hand",
         "inventory_value" = a."inventory_value" + b."inventory_value",
         "avg_cost" = CASE WHEN a."qty_on_hand" + b."qty_on_hand" > 0
           THEN ROUND((a."inventory_value" + b."inventory_value") / (a."qty_on_hand" + b."qty_on_hand"), 2)
           ELSE a."avg_cost" END
       FROM "${table}" b WHERE ${same}`,
    );
    await q.query(`DELETE FROM "${table}" b USING "${table}" a WHERE ${same}`);
  }

  private async rebuildSourceCheck(
    q: QueryRunner,
    sources: string[],
    suffix: string,
  ): Promise<void> {
    await q.query(
      `ALTER TABLE "${JOURNAL}" DROP CONSTRAINT IF EXISTS "${JOURNAL_CHECK}"`,
    );
    await q.query(
      `ALTER TABLE "${JOURNAL}" ADD CONSTRAINT "${JOURNAL_CHECK}" CHECK ("source_type" IN (${sourceList(sources)}))${suffix}`,
    );
  }
}
