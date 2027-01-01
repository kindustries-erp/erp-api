import { plainToInstance } from 'class-transformer';
import type { SpreadsheetSheetDto } from './spreadsheet-sheet.dto';
import { SpreadsheetSheetsField } from './spreadsheet-sheets.field';

class SheetsHolder {
  @SpreadsheetSheetsField()
  sheets: SpreadsheetSheetDto[];
}

/** Một sheet như khi API nhận: luôn đi qua trường `sheets` của DTO cha. */
export const toSheetDto = (sheet: object): SpreadsheetSheetDto =>
  plainToInstance(SheetsHolder, { sheets: [sheet] }).sheets[0];
