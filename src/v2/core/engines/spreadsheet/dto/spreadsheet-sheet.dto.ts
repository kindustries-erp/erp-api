import { ApiProperty } from '@nestjs/swagger';
import { Exclude, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  SpreadsheetBorderLineStyle,
  SpreadsheetCellAlign,
  SpreadsheetCellFormat,
  SpreadsheetCellVerticalAlign,
} from '../enums/spreadsheet-style.enum';

import { MaxCellNoteLength } from '../validators/max-cell-note-length.validator';
import {
  SPREADSHEET_MAX_COLS,
  SPREADSHEET_MAX_FREEZE_COLS,
  SPREADSHEET_MAX_FREEZE_ROWS,
  SPREADSHEET_MAX_NOTE_LENGTH,
  SPREADSHEET_MAX_ROWS,
} from './spreadsheet-limits.constants';
import { SpreadsheetMergeDto } from './spreadsheet-merge.dto';
import { SpreadsheetPivotDto } from './spreadsheet-pivot.dto';

export * from './spreadsheet-limits.constants';
export { SpreadsheetMergeDto } from './spreadsheet-merge.dto';

export class SpreadsheetBorderEdgeDto {
  @IsEnum(SpreadsheetBorderLineStyle)
  style: SpreadsheetBorderLineStyle;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  color?: string;
}

export class SpreadsheetCellBorderDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => SpreadsheetBorderEdgeDto)
  top?: SpreadsheetBorderEdgeDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => SpreadsheetBorderEdgeDto)
  right?: SpreadsheetBorderEdgeDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => SpreadsheetBorderEdgeDto)
  bottom?: SpreadsheetBorderEdgeDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => SpreadsheetBorderEdgeDto)
  left?: SpreadsheetBorderEdgeDto;
}

export class SpreadsheetCellStyleDto {
  @IsOptional()
  @IsBoolean()
  bold?: boolean;

  @IsOptional()
  @IsBoolean()
  italic?: boolean;

  @IsOptional()
  @IsBoolean()
  underline?: boolean;

  @IsOptional()
  @IsBoolean()
  strike?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(8)
  @Max(48)
  fontSize?: number;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  bg?: string;

  @IsOptional()
  @IsEnum(SpreadsheetCellAlign)
  align?: SpreadsheetCellAlign;

  @IsOptional()
  @IsEnum(SpreadsheetCellVerticalAlign)
  verticalAlign?: SpreadsheetCellVerticalAlign;

  @IsOptional()
  @IsBoolean()
  wrap?: boolean;

  /** Số nấc thụt lề của nhãn pivot kiểu Gọn, như Indent của Excel. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(15)
  indent?: number;

  @IsOptional()
  @IsEnum(SpreadsheetCellFormat)
  format?: SpreadsheetCellFormat;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  decimalPlaces?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => SpreadsheetCellBorderDto)
  border?: SpreadsheetCellBorderDto;
}

export class SpreadsheetSheetDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  id: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  name: string;

  @ApiProperty({ default: 50 })
  @IsInt()
  @Min(1)
  @Max(SPREADSHEET_MAX_ROWS)
  rowCount: number;

  @ApiProperty({ default: 20 })
  @IsInt()
  @Min(1)
  @Max(SPREADSHEET_MAX_COLS)
  colCount: number;

  @IsOptional()
  @IsObject()
  colWidths?: Record<string, number>;

  @IsOptional()
  @IsObject()
  rowHeights?: Record<string, number>;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_FREEZE_ROWS)
  freezeRow?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_FREEZE_COLS)
  freezeCol?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_ROWS - 1)
  filterRow?: number | null;

  /** Dòng cuối của vùng lọc (0-based, tính cả dòng này); null = lọc đến hết bảng. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_ROWS - 1)
  filterRowEnd?: number | null;

  /** Cột đầu và cuối của vùng lọc (0-based, tính cả hai); null = mọi cột. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(SPREADSHEET_MAX_COLS - 1, { each: true })
  filterColRange?: [number, number] | null;

  @IsOptional()
  @IsObject()
  columnFilters?: Record<string, string[]>;

  /** Chỉ số dòng/cột bị ẩn tay (0-based). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(SPREADSHEET_MAX_ROWS)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(SPREADSHEET_MAX_ROWS - 1, { each: true })
  hiddenRows?: number[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(SPREADSHEET_MAX_COLS)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(SPREADSHEET_MAX_COLS - 1, { each: true })
  hiddenCols?: number[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => SpreadsheetMergeDto)
  merges?: SpreadsheetMergeDto[];

  /** Có trường này thì sheet là pivot; `cells` là kết quả web đã dựng. */
  @IsOptional()
  @ValidateNested()
  @Type(() => SpreadsheetPivotDto)
  pivot?: SpreadsheetPivotDto;

  /** Không qua bước chuyển đổi của `class-transformer`; DTO cha gắn lại bằng `SpreadsheetSheetsField`. */
  @ApiProperty({ type: Object })
  @Exclude({ toClassOnly: true })
  @IsObject()
  @MaxCellNoteLength(SPREADSHEET_MAX_NOTE_LENGTH)
  cells: Record<
    string,
    { raw: string; style?: SpreadsheetCellStyleDto; note?: string }
  >;
}
