import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ghi chú sửa chữa khi hoàn thành phiếu dịch vụ garage: `cases_garage.completion_note`.
 * In ở báo giá sửa chữa (PDF, Excel) và nhắc lại khi tạo phiếu mới cùng biển. Trường V2 sở hữu, sync KGara
 * không ghi; dữ liệu cũ để trống.
 */
export class AddCaseCompletionNoteGarage20261217100000 implements MigrationInterface {
  name = 'AddCaseCompletionNoteGarage20261217100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage" ADD COLUMN IF NOT EXISTS "completion_note" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cases_garage" DROP COLUMN IF EXISTS "completion_note"`,
    );
  }
}
