import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import {
  SpreadsheetPivotAggregate,
  SpreadsheetPivotDateGroup,
  SpreadsheetPivotGrandTotalScope,
  SpreadsheetPivotLayout,
  SpreadsheetPivotShowAs,
  SpreadsheetPivotSort,
  SpreadsheetPivotSubtotalPosition,
} from '../enums/spreadsheet-pivot.enum';
import {
  SPREADSHEET_MAX_COLS,
  SPREADSHEET_MAX_ROWS,
  SPREADSHEET_PIVOT_MAX_COLS,
  SPREADSHEET_PIVOT_MAX_FILTERS,
  SPREADSHEET_PIVOT_MAX_KEY_LENGTH,
  SPREADSHEET_PIVOT_MAX_ROWS,
  SPREADSHEET_PIVOT_MAX_VALUES,
} from './spreadsheet-limits.constants';

export class SpreadsheetPivotRangeDto {
  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_ROWS - 1)
  minRow: number;

  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_ROWS - 1)
  maxRow: number;

  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_COLS - 1)
  minCol: number;

  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_COLS - 1)
  maxCol: number;

  /** Người dùng chọn một phần bảng: web không tự nới xuống các dòng bên dưới. */
  @IsOptional()
  @IsBoolean()
  exact?: boolean;
}

class SpreadsheetPivotColumnDto {
  @IsInt()
  @Min(0)
  @Max(SPREADSHEET_MAX_COLS - 1)
  col: number;

  @IsString()
  @MaxLength(SPREADSHEET_PIVOT_MAX_KEY_LENGTH)
  title: string;
}

export class SpreadsheetPivotFieldDto extends SpreadsheetPivotColumnDto {
  @IsOptional()
  @IsEnum(SpreadsheetPivotDateGroup)
  dateGroup?: SpreadsheetPivotDateGroup;
}

export class SpreadsheetPivotValueFieldDto extends SpreadsheetPivotColumnDto {
  @IsEnum(SpreadsheetPivotAggregate)
  aggregate: SpreadsheetPivotAggregate;
}

export class SpreadsheetPivotFilterFieldDto extends SpreadsheetPivotFieldDto {
  @IsArray()
  @ArrayMaxSize(SPREADSHEET_MAX_ROWS)
  @IsString({ each: true })
  @MaxLength(SPREADSHEET_PIVOT_MAX_KEY_LENGTH, { each: true })
  excluded: string[];
}

export class SpreadsheetPivotOptionsDto {
  @IsEnum(SpreadsheetPivotShowAs)
  showAs: SpreadsheetPivotShowAs;

  @IsEnum(SpreadsheetPivotSort)
  sort: SpreadsheetPivotSort;

  @IsBoolean()
  grandTotal: boolean;

  @IsBoolean()
  subtotal: boolean;

  /** Các trường dưới đây không có ở pivot đã lưu trước đó; thiếu thì web dùng mặc định. */
  @IsOptional()
  @IsEnum(SpreadsheetPivotLayout)
  layout?: SpreadsheetPivotLayout;

  @IsOptional()
  @IsEnum(SpreadsheetPivotSubtotalPosition)
  subtotalPosition?: SpreadsheetPivotSubtotalPosition;

  @IsOptional()
  @IsEnum(SpreadsheetPivotGrandTotalScope)
  grandTotalScope?: SpreadsheetPivotGrandTotalScope;

  @IsOptional()
  @IsBoolean()
  repeatLabels?: boolean;

  @IsOptional()
  @IsBoolean()
  blankRows?: boolean;
}

/** Cấu hình pivot của sheet; hình dạng khớp `SpreadsheetPivot` phía web. */
export class SpreadsheetPivotDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  sourceSheetId: string;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => SpreadsheetPivotRangeDto)
  range: SpreadsheetPivotRangeDto;

  @IsArray()
  @ArrayMaxSize(SPREADSHEET_PIVOT_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => SpreadsheetPivotFieldDto)
  rows: SpreadsheetPivotFieldDto[];

  @IsArray()
  @ArrayMaxSize(SPREADSHEET_PIVOT_MAX_COLS)
  @ValidateNested({ each: true })
  @Type(() => SpreadsheetPivotFieldDto)
  cols: SpreadsheetPivotFieldDto[];

  @IsArray()
  @ArrayMaxSize(SPREADSHEET_PIVOT_MAX_VALUES)
  @ValidateNested({ each: true })
  @Type(() => SpreadsheetPivotValueFieldDto)
  values: SpreadsheetPivotValueFieldDto[];

  @IsArray()
  @ArrayMaxSize(SPREADSHEET_PIVOT_MAX_FILTERS)
  @ValidateNested({ each: true })
  @Type(() => SpreadsheetPivotFilterFieldDto)
  filters: SpreadsheetPivotFilterFieldDto[];

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => SpreadsheetPivotOptionsDto)
  options: SpreadsheetPivotOptionsDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(SPREADSHEET_MAX_ROWS)
  @IsString({ each: true })
  @MaxLength(3 * SPREADSHEET_PIVOT_MAX_KEY_LENGTH, { each: true })
  collapsed?: string[];
}
