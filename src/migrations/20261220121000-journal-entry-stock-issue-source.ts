import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'journal_entries_finance';
const CHECK = `CHK_${TABLE}_source_type`;

/**
 * Sổ nhật ký nhận thêm nguồn `STOCK_ISSUE` (bút toán giá vốn từ phiếu xuất kho garage).
 * `down()` dựng lại ràng buộc cũ ở dạng NOT VALID: không xóa bút toán kho đã có, chỉ chặn ghi mới.
 */
export class JournalEntryStockIssueSource20261220121000 implements MigrationInterface {
  name = 'JournalEntryStockIssueSource20261220121000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "${TABLE}" DROP CONSTRAINT IF EXISTS "${CHECK}"`,
    );
    await queryRunner.query(
      `ALTER TABLE "${TABLE}" ADD CONSTRAINT "${CHECK}"
         CHECK ("source_type" IN ('INVOICE', 'BANK', 'CASH', 'MANUAL', 'STOCK_ISSUE'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "${TABLE}" DROP CONSTRAINT IF EXISTS "${CHECK}"`,
    );
    await queryRunner.query(
      `ALTER TABLE "${TABLE}" ADD CONSTRAINT "${CHECK}"
         CHECK ("source_type" IN ('INVOICE', 'BANK', 'CASH', 'MANUAL')) NOT VALID`,
    );
  }
}
