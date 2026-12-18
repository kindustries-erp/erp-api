import { MigrationInterface, QueryRunner } from 'typeorm';

/** V2 chép dòng hàng sang V1 trong cùng transaction nên hai bảng phải cùng độ dài. */
export const INVOICE_ITEM_TABLES = [
  'finance_invoice_items',
  'erp_invoice_items',
];
const OLD_LENGTH = 32;
const NEW_LENGTH = 128;

/**
 * Nới `item_code` từ 32 lên 128 ký tự (bằng các bảng kho và mua hàng). Một số người bán dùng tên hàng
 * làm mã, dài hơn 32 ký tự, khiến cả hóa đơn không lưu được dòng hàng.
 */
export class WidenInvoiceItemCode20261218190000 implements MigrationInterface {
  name = 'WidenInvoiceItemCode20261218190000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of INVOICE_ITEM_TABLES) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "item_code" TYPE varchar(${NEW_LENGTH})`,
      );
    }
  }

  /** Mã dài hơn 32 ký tự bị cắt phần đuôi khi thu cột. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of INVOICE_ITEM_TABLES) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "item_code" TYPE varchar(${OLD_LENGTH}) USING left("item_code", ${OLD_LENGTH})`,
      );
    }
  }
}
