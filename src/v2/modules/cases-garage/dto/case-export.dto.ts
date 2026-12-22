import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { CaseOrigin, CaseSource } from '../entities/case-garage.enums';
import { CASE_SHEET_COLUMN_KEYS } from '../export/cases-sheet.columns';

export const CASE_EXPORT_MODES = ['by-period', 'by-current-filter'] as const;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DAY_MESSAGE = 'Ngày phải theo dạng YYYY-MM-DD';
const JSON_MAX = 50000;

/**
 * Điều kiện xuất Excel vụ việc.
 * - `by-period`: dùng `date_from`, `date_to`, `date_type`, `classification`, `status`.
 * - `by-current-filter`: cùng tham số với list (`search`, `sort`, `column_*`, `date_ranges`, `origin`,
 *   `date_from`/`date_to` lọc ngày phát sinh).
 */
export class ExportCasesDto {
  @ApiProperty({ enum: CASE_EXPORT_MODES })
  @IsIn(CASE_EXPORT_MODES)
  mode: (typeof CASE_EXPORT_MODES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE })
  date_from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE })
  date_to?: string;

  @ApiPropertyOptional({ enum: ['completion_date', 'case_date'] })
  @IsOptional()
  @IsIn(['completion_date', 'case_date'])
  date_type?: 'completion_date' | 'case_date';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  classification?: string;

  @ApiPropertyOptional({ enum: ['completed', 'all'] })
  @IsOptional()
  @IsIn(['completed', 'all'])
  status?: 'completed' | 'all';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  search?: string;

  @ApiPropertyOptional({ description: '`a,-b` như list' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  sort?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(JSON_MAX)
  column_filters?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(JSON_MAX)
  column_search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(JSON_MAX)
  column_operators?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(JSON_MAX)
  date_ranges?: string;

  @ApiPropertyOptional({ enum: CaseOrigin })
  @IsOptional()
  @IsEnum(CaseOrigin)
  origin?: CaseOrigin;

  @ApiPropertyOptional({
    enum: CaseSource,
    description:
      'Tab nguồn phiếu (áp cho cả hai mode): KGARA_OJ = TK2 KGara, REGULAR = phiếu còn lại',
  })
  @IsOptional()
  @IsEnum(CaseSource)
  caseSource?: CaseSource;

  @ApiPropertyOptional({
    type: [String],
    description: 'Cột sheet bảng kê; bỏ trống là bộ cột mặc định',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(CASE_SHEET_COLUMN_KEYS, { each: true })
  selectedColumns?: string[];
}
