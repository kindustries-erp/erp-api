import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

import { ExtraDataField } from '@/v2/core/platform/base';
import {
  MaxJsonPayloadBytes,
  SPREADSHEET_MAX_PAYLOAD_BYTES,
  SPREADSHEET_MAX_SHEETS,
  SpreadsheetSheetDto,
  SpreadsheetSheetsField,
  type SpreadsheetSheetData,
} from '@/v2/core/engines/spreadsheet';

export class CreateSpreadsheetPersonalDto {
  @ApiProperty({ example: 'Bảng tính dự toán chi phí' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  activeSheetId?: string | null;

  @ApiProperty({ type: [SpreadsheetSheetDto] })
  @IsArray()
  @ArrayMaxSize(SPREADSHEET_MAX_SHEETS)
  @SpreadsheetSheetsField()
  @MaxJsonPayloadBytes(SPREADSHEET_MAX_PAYLOAD_BYTES)
  sheets: SpreadsheetSheetData[];

  @ApiPropertyOptional({ type: Object })
  @ExtraDataField()
  extraData?: Record<string, unknown>;
}
