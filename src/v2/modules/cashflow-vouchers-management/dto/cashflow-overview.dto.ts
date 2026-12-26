import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { PeriodCompareDto } from '@/common/dto/period-compare.dto';
import {
  PARTNER_FLOW_SORTS,
  type PartnerFlowSort,
} from '../helpers/cashflow-partner-flow.sql';

const FLOW_FILTERS = ['IN', 'OUT', 'UNLINKED'] as const;
export type PartnerFlowFilter = (typeof FLOW_FILTERS)[number];

/** Danh sách dòng tiền theo đối tượng. */
export class QueryCashflowPartnersDto extends PeriodCompareDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ enum: FLOW_FILTERS })
  @IsOptional()
  @IsIn(FLOW_FILTERS)
  flow?: PartnerFlowFilter;

  @ApiPropertyOptional({ enum: Object.keys(PARTNER_FLOW_SORTS) })
  @IsOptional()
  @IsIn(Object.keys(PARTNER_FLOW_SORTS))
  sortBy?: PartnerFlowSort;

  @ApiPropertyOptional({ enum: ['ASC', 'DESC'] })
  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  sortDir?: 'ASC' | 'DESC';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

/** Chi tiết một đối tượng. */
export class QueryCashflowPartnerDetailDto extends PeriodCompareDto {
  @ApiProperty({ description: 'Khóa đối tượng lấy từ danh sách' })
  @IsString()
  @MaxLength(600)
  partnerKey: string;
}
