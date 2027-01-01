import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { RECONCILIATION_GARAGE_WEB_MAX_CASES } from '../helpers/reconciliation-garage-columns';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Phạm vi đối soát: theo kỳ (ngày phát sinh PDV) hoặc theo danh sách PDV. */
export class OpenReconciliationGarageDto {
  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @Matches(DATE_ONLY)
  dateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(DATE_ONLY)
  dateTo?: string;

  @ApiPropertyOptional({ type: [String], description: 'Id phiếu dịch vụ' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(RECONCILIATION_GARAGE_WEB_MAX_CASES)
  @IsUUID('all', { each: true })
  caseIds?: string[];
}

export class ApplyReconciliationGarageDto {
  @ApiProperty({
    type: [String],
    description: 'Id các dòng tạo phiếu được chọn',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  changeIds: string[];
}

export class RevertReconciliationGarageDto {
  @ApiPropertyOptional({ description: 'true = chỉ xem trước' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  dryRun?: boolean;
}

export class QueryReconciliationGarageDto {
  @ApiPropertyOptional({ description: 'Chỉ lô có phiếu dịch vụ này' })
  @IsOptional()
  @IsUUID('all')
  caseId?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class FileReconciliationGarageDto {
  @ApiPropertyOptional({
    enum: ['original', 'result'],
    description:
      'original = file đã tải/upload; result = file kết quả sau khi áp dụng',
  })
  @IsOptional()
  @IsIn(['original', 'result'])
  variant?: 'original' | 'result';
}
