import { MigrationInterface, QueryRunner } from 'typeorm';

const HEADER_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['vat_amount', 'numeric(18,2)'],
  ['customer_receivable_amount', 'numeric(18,2)'],
  ['insurer_receivable_amount', 'numeric(18,2)'],
  ['quote_detail', 'jsonb'],
];

const LINE_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['print_group_name', 'varchar(255)'],
  ['is_insurance', 'boolean'],
  ['insurance_approved_amount', 'numeric(18,2)'],
  ['total_cost', 'numeric(18,2)'],
  ['cost_allocation_type', 'varchar(50)'],
];

/**
 * Cột cho danh sách và báo giá của vụ việc garage v2, thay cho việc V1 đọc `kgara_cases.raw_data`:
 * thuế GTGT, phải thu KH/BH, đầu phiếu báo giá (`quote_detail`) và field báo giá của dòng.
 * Chỉ thêm cột nullable; dữ liệu do projector và script backfill ghi.
 */
export class AddQuoteFieldsCasesGarage20261129090000 implements MigrationInterface {
  name = 'AddQuoteFieldsCasesGarage20261129090000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, columns] of this.targets()) {
      for (const [column, type] of columns) {
        await queryRunner.query(
          `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${column}" ${type} NULL`,
        );
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table, columns] of this.targets()) {
      for (const [column] of columns) {
        await queryRunner.query(
          `ALTER TABLE "${table}" DROP COLUMN IF EXISTS "${column}"`,
        );
      }
    }
  }

  private targets() {
    return [
      ['cases_garage', HEADER_COLUMNS],
      ['case_lines_garage', LINE_COLUMNS],
    ] as const;
  }
}
