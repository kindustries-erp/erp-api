import { MigrationInterface, QueryRunner } from 'typeorm';

const RENAMES: ReadonlyArray<readonly [string, string]> = [
  ['PK_personal_spreadsheets_id', 'PK_spreadsheet_personal_id'],
  [
    'CHK_personal_spreadsheets_extra_data_object',
    'CHK_spreadsheet_personal_extra_data_object',
  ],
  [
    'CHK_personal_spreadsheets_sheets_array',
    'CHK_spreadsheet_personal_sheets_array',
  ],
];

const INDEX_RENAMES: ReadonlyArray<readonly [string, string]> = [
  [
    'IDX_personal_spreadsheets_created_by',
    'IDX_spreadsheet_personal_created_by',
  ],
  [
    'IDX_personal_spreadsheets_is_deleted',
    'IDX_spreadsheet_personal_is_deleted',
  ],
];

/** Đổi tên bảng theo chuẩn `<gốc>_<hậu tố>`: personal_spreadsheets → spreadsheet_personal. */
export class RenamePersonalSpreadsheetsToSpreadsheetPersonal1795100000000 implements MigrationInterface {
  name = 'RenamePersonalSpreadsheetsToSpreadsheetPersonal1795100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.rename(
      queryRunner,
      'personal_spreadsheets',
      'spreadsheet_personal',
      false,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.rename(
      queryRunner,
      'spreadsheet_personal',
      'personal_spreadsheets',
      true,
    );
  }

  private async rename(
    queryRunner: QueryRunner,
    fromTable: string,
    toTable: string,
    reverse: boolean,
  ): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "${fromTable}" RENAME TO "${toTable}"`,
    );
    for (const [oldName, newName] of RENAMES) {
      const [from, to] = reverse ? [newName, oldName] : [oldName, newName];
      await queryRunner.query(
        `ALTER TABLE "${toTable}" RENAME CONSTRAINT "${from}" TO "${to}"`,
      );
    }
    for (const [oldName, newName] of INDEX_RENAMES) {
      const [from, to] = reverse ? [newName, oldName] : [oldName, newName];
      await queryRunner.query(`ALTER INDEX "${from}" RENAME TO "${to}"`);
    }
  }
}
