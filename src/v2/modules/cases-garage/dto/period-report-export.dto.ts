import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  Matches,
} from 'class-validator';
import {
  ACCEPTED_PERIOD_REPORT_SECTION_KEYS,
  PERIOD_REPORT_SECTION_KEYS,
  type PeriodReportSectionKey,
} from './period-report.types';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DAY_MESSAGE = 'Ngày phải theo dạng YYYY-MM-DD';

/**
 * Điều kiện xuất báo cáo kỳ Garage V2 (tab Tổng quan), cùng tên trường với V1 `GarageDashboardExportDto`.
 * Thiếu `reportSections` thì xuất đủ 6 mục.
 */
export class ExportPeriodReportDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE })
  to?: string;

  @ApiPropertyOptional({ enum: PERIOD_REPORT_SECTION_KEYS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(ACCEPTED_PERIOD_REPORT_SECTION_KEYS, { each: true })
  reportSections?: PeriodReportSectionKey[];
}
