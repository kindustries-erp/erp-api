import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID, Matches } from 'class-validator';

import { TableQueryDto } from '@/common/dto/table-query.dto';
import {
  OpexCostGroup,
  OpexSource,
} from '../entities/operating-expense-garage.enums';

/** Kỳ dạng `YYYY-MM`. */
export const OPEX_PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Truy vấn list opex garage V2. Bộ lọc header cột (`column_filters`, `column_search`, `sorts`) có sẵn trong
 * `TableQueryDto`. Chi nhánh: header `x-erp-branch-id` hoặc `branchId` (lọc `= ANY(branch_ids)`).
 */
export class QueryOperatingExpenseGarageDto extends TableQueryDto {
  @ApiPropertyOptional({
    example: '2026-01',
    description: 'Từ kỳ (YYYY-MM), gồm kỳ này',
  })
  @IsOptional()
  @Matches(OPEX_PERIOD_PATTERN)
  periodFrom?: string;

  @ApiPropertyOptional({
    example: '2026-12',
    description: 'Đến kỳ (YYYY-MM), gồm kỳ này',
  })
  @IsOptional()
  @Matches(OPEX_PERIOD_PATTERN)
  periodTo?: string;

  @ApiPropertyOptional({ enum: OpexCostGroup })
  @IsOptional()
  @IsIn(Object.values(OpexCostGroup))
  costGroup?: OpexCostGroup;

  @ApiPropertyOptional({ enum: OpexSource })
  @IsOptional()
  @IsIn(Object.values(OpexSource))
  source?: OpexSource;

  @ApiPropertyOptional({ description: 'Lọc dòng áp dụng cho chi nhánh này' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
