import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { ExtraDataField } from '@/v2/core/platform/base';
import {
  MaxJsonPayloadBytes,
  SPREADSHEET_MAX_PAYLOAD_BYTES,
  SPREADSHEET_MAX_SHEETS,
  SpreadsheetSheetDto,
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
  @ValidateNested({ each: true })
  @Type(() => SpreadsheetSheetDto)
  @MaxJsonPayloadBytes(SPREADSHEET_MAX_PAYLOAD_BYTES)
  sheets: SpreadsheetSheetData[];

  @ApiPropertyOptional({ type: Object })
  @ExtraDataField()
  extraData?: Record<string, unknown>;
}
