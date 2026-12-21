import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

import {
  EINVOICE_SYNC_RUN_KINDS,
  EINVOICE_SYNC_RUN_STATUSES,
  type EinvoiceSyncRunKind,
  type EinvoiceSyncRunStatus,
} from '../entities/einvoice-sync-run.types';

/** Lọc danh sách lượt đồng bộ, mới nhất trước. */
export class EinvoiceSyncRunsQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;

  @ApiPropertyOptional({ enum: EINVOICE_SYNC_RUN_STATUSES })
  @IsOptional()
  @IsIn(EINVOICE_SYNC_RUN_STATUSES as unknown as string[])
  status?: EinvoiceSyncRunStatus;

  @ApiPropertyOptional({ enum: EINVOICE_SYNC_RUN_KINDS })
  @IsOptional()
  @IsIn(EINVOICE_SYNC_RUN_KINDS as unknown as string[])
  kind?: EinvoiceSyncRunKind;

  @ApiPropertyOptional({ enum: ['IN', 'OUT'] })
  @IsOptional()
  @IsIn(['IN', 'OUT'])
  direction?: 'IN' | 'OUT';
}

/** Đọc log của một lượt sau `afterSeq` (nối tiếp terminal mà không lấy trùng). */
export class EinvoiceSyncRunLinesQueryDto {
  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  afterSeq?: number = 0;

  @ApiPropertyOptional({ default: 1000, minimum: 1, maximum: 5000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5000)
  pageSize?: number = 1000;
}
