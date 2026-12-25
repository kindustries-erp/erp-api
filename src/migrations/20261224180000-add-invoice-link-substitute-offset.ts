import { MigrationInterface, QueryRunner } from 'typeorm';

const LINKS = 'invoice_item_links_garage';

/**
 * Hóa đơn thay thế (KINDU-6199). `is_substitute`: dòng hóa đơn đứng thay cho hàng khác, tên trên hóa đơn không
 * dùng để học. `offset_receipt_line_id` + `offset_qty`: dòng phiếu nhập không hóa đơn được dòng này bù và số
 * lượng bù. `offset_posting_id`: chứng từ chuyển ngăn Y=0 sang Y=1 trong sổ kho thật của lần bù hiện tại.
 * Chỉ thêm cột, không ghi dữ liệu.
 */
export class AddInvoiceLinkSubstituteOffset20261224180000 implements MigrationInterface {
  name = 'AddInvoiceLinkSubstituteOffset20261224180000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "${LINKS}"
        ADD COLUMN IF NOT EXISTS "is_substitute" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "offset_receipt_line_id" uuid,
        ADD COLUMN IF NOT EXISTS "offset_qty" numeric(18,3),
        ADD COLUMN IF NOT EXISTS "offset_posting_id" uuid
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_${LINKS}_offset_receipt_line"
        ON "${LINKS}" ("offset_receipt_line_id") WHERE "offset_receipt_line_id" IS NOT NULL
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_${LINKS}_offset_receipt_line"`);
    await q.query(`
      ALTER TABLE "${LINKS}"
        DROP COLUMN IF EXISTS "offset_posting_id",
        DROP COLUMN IF EXISTS "offset_qty",
        DROP COLUMN IF EXISTS "offset_receipt_line_id",
        DROP COLUMN IF EXISTS "is_substitute"
    `);
  }
}
