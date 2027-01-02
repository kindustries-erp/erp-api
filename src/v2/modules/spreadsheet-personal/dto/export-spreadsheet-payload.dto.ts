import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

import {
  SPREADSHEET_MAX_SHEETS,
  SpreadsheetExportFormat,
  SpreadsheetSheetDto,
  SpreadsheetSheetsField,
  type SpreadsheetSheetData,
} from '@/v2/core/engines/spreadsheet';

export class ExportSpreadsheetPayloadDto {
  @ApiPropertyOptional({ example: 'Bang tinh ca nhan' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  title?: string;

  @ApiProperty({ type: [SpreadsheetSheetDto] })
  @IsArray()
  @IsNotEmpty()
  @ArrayMaxSize(SPREADSHEET_MAX_SHEETS)
  @SpreadsheetSheetsField()
  sheets: SpreadsheetSheetData[];

  @ApiPropertyOptional({
    enum: SpreadsheetExportFormat,
    default: SpreadsheetExportFormat.XLSX,
    description: 'xlsm: kèm macro tô hàng, cột đang chọn',
  })
  @IsOptional()
  @IsEnum(SpreadsheetExportFormat)
  format?: SpreadsheetExportFormat;
}
