import { MigrationInterface, QueryRunner } from 'typeorm';

const MATCHES = 'goods_receipt_invoice_matches_garage';
const NO_INVOICE = 'goods_receipt_no_invoice_garage';
const JOURNAL = 'journal_entries_finance';
const JOURNAL_CHECK = `CHK_${JOURNAL}_source_type`;
const OLD_SOURCES = [
  'INVOICE',
  'BANK',
  'CASH',
  'MANUAL',
  'STOCK_ISSUE',
  'GOODS_RECEIPT',
  'STOCK_RECEIPT',
  'STOCK_ADJUSTMENT',
  'SERVICE_CASE',
  'PURCHASE_ACCEPTANCE',
  'GARAGE_PAYMENT',
  'STOCK_TRANSFER',
];
const NEW_SOURCES = [...OLD_SOURCES, 'RECEIPT_NO_INVOICE'];

/**
 * Phiếu nhập Garage ba trạng thái hóa đơn (KINDU-6266): bảng khớp dòng phiếu nhập với dòng hóa đơn mua, bảng các
 * lần chốt "Không có hóa đơn", và nguồn bút toán `RECEIPT_NO_INVOICE`. Trạng thái tính từ hai bảng này cùng
 * `has_invoice`, không lưu cột riêng. Không đổi dữ liệu cũ.
 */
export class GoodsReceiptInvoiceStatus20261225180000 implements MigrationInterface {
  name = 'GoodsReceiptInvoiceStatus20261225180000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${MATCHES}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "receipt_line_id" uuid NOT NULL
          REFERENCES "goods_receipt_lines_garage" ("id") ON DELETE CASCADE,
        "link_id" uuid NOT NULL
          REFERENCES "invoice_item_links_garage" ("id") ON DELETE CASCADE,
        "qty" numeric(18,3) NOT NULL,
        "matched_by" varchar(8) NOT NULL,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "removed_by" uuid,
        "removed_at" timestamptz,
        CONSTRAINT "ck_gr_invoice_matches_garage_qty" CHECK ("qty" > 0),
        CONSTRAINT "ck_gr_invoice_matches_garage_by" CHECK ("matched_by" IN ('AUTO', 'MANUAL'))
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "ux_gr_invoice_matches_garage_pair"
        ON "${MATCHES}" ("receipt_line_id", "link_id")
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "ix_gr_invoice_matches_garage_link"
        ON "${MATCHES}" ("link_id")
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${NO_INVOICE}" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "receipt_line_id" uuid NOT NULL
          REFERENCES "goods_receipt_lines_garage" ("id") ON DELETE RESTRICT,
        "qty" numeric(18,3) NOT NULL,
        "issued_qty" numeric(18,3) NOT NULL DEFAULT 0,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "reverted_by" uuid,
        "reverted_at" timestamptz,
        CONSTRAINT "ck_gr_no_invoice_garage_qty"
          CHECK ("qty" > 0 AND "issued_qty" >= 0 AND "issued_qty" <= "qty")
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "ux_gr_no_invoice_garage_active"
        ON "${NO_INVOICE}" ("receipt_line_id") WHERE "reverted_at" IS NULL
    `);
    await this.setCheck(q, NEW_SOURCES);
  }

  public async down(q: QueryRunner): Promise<void> {
    const [{ count: active }] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${NO_INVOICE}" WHERE "reverted_at" IS NULL`,
    )) as [{ count: number }];
    if (active > 0) {
      throw new Error(
        `Còn ${active} dòng phiếu nhập đã chốt không có hóa đơn, hãy bỏ chốt trước khi gỡ bảng`,
      );
    }
    const [{ count: entries }] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${JOURNAL}" WHERE "source_type" = 'RECEIPT_NO_INVOICE'`,
    )) as [{ count: number }];
    if (entries > 0) {
      throw new Error(
        `${JOURNAL} còn ${entries} bút toán chốt không có hóa đơn, không thu hẹp CHECK được`,
      );
    }
    await this.setCheck(q, OLD_SOURCES);
    await q.query(`DROP TABLE IF EXISTS "${NO_INVOICE}"`);
    await q.query(`DROP TABLE IF EXISTS "${MATCHES}"`);
  }

  private async setCheck(q: QueryRunner, sources: string[]): Promise<void> {
    await q.query(
      `ALTER TABLE "${JOURNAL}" DROP CONSTRAINT IF EXISTS "${JOURNAL_CHECK}"`,
    );
    await q.query(
      `ALTER TABLE "${JOURNAL}" ADD CONSTRAINT "${JOURNAL_CHECK}" CHECK ("source_type" IN (${sources
        .map((source) => `'${source}'`)
        .join(', ')}))`,
    );
  }
}
