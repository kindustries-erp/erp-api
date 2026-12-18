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

import {
  SPREADSHEET_MAX_SHEETS,
  SpreadsheetSheetDto,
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
  @ValidateNested({ each: true })
  @Type(() => SpreadsheetSheetDto)
  sheets: SpreadsheetSheetData[];
}
