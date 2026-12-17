import { IsInt, Max, Min } from 'class-validator';

import {
  SPREADSHEET_MAX_COLS,
  SPREADSHEET_MAX_ROWS,
} from './spreadsheet-limits.constants';

/** Vùng gộp ô: ô trên-trái (0-based) và số dòng/cột phủ (≥ 1). */
export class SpreadsheetMergeDto {
  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_ROWS - 1)
  row: number;

  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_COLS - 1)
  col: number;

  @IsInt()
  @Min(1)
  @Max(SPREADSHEET_MAX_ROWS)
  rowSpan: number;

  @IsInt()
  @Min(1)
  @Max(SPREADSHEET_MAX_COLS)
  colSpan: number;
}
