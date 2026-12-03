import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import { SummaryMetric } from '@/common/utils/table-query';
import {
  OpexCostGroup,
  OpexRecurrenceType,
  OpexSource,
} from '../entities/operating-expense-garage.enums';

export class OpexBranchDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  code: string;

  @ApiProperty()
  name: string;
}

/** Một dòng opex garage V2. Tiền là chuỗi numeric(18,2). */
export class OperatingExpenseGarageResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ type: Object })
  extraData: Record<string, unknown>;

  @ApiProperty()
  periodYear: number;

  @ApiProperty()
  periodMonth: number;

  @ApiProperty({ example: '11/2026' })
  period: string;

  @ApiProperty({ example: '2026-11-01' })
  periodStart: string;

  @ApiProperty()
  categoryKey: string;

  @ApiProperty()
  categoryName: string;

  @ApiProperty({ enum: OpexCostGroup })
  costGroup: OpexCostGroup;

  @ApiProperty({ example: '1500000.00' })
  amount: string;

  @ApiProperty({ example: '0.00' })
  ojAmount: string;

  @ApiPropertyOptional()
  note?: string;

  @ApiPropertyOptional({ enum: OpexRecurrenceType })
  recurrenceType?: OpexRecurrenceType;

  @ApiPropertyOptional()
  recurrenceUntilYear?: number;

  @ApiPropertyOptional()
  recurrenceUntilMonth?: number;

  @ApiPropertyOptional()
  recurrenceAnchorId?: string;

  @ApiProperty({ enum: OpexSource })
  source: OpexSource;

  @ApiPropertyOptional()
  sourceCashflowVoucherId?: string;

  @ApiProperty({ description: 'Dòng sinh từ phiếu chi: chỉ đọc' })
  isReadOnly: boolean;

  @ApiProperty({ type: [String] })
  branchIds: string[];

  @ApiProperty({ type: () => [OpexBranchDto] })
  branches: OpexBranchDto[];

  @ApiPropertyOptional()
  createdBy?: string;

  @ApiPropertyOptional()
  updatedBy?: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

/**
 * Response list chuẩn v2. `summaries` theo chuẩn chung (`total`, `pageSubtotal`, `cumulative` cho từng key),
 * mặc định gồm `amount` và `ojAmount`; `total` tính trên toàn bộ kết quả lọc.
 */
export class OperatingExpenseGarageListResponseDto {
  @ApiProperty({ type: () => [OperatingExpenseGarageResponseDto] })
  items: OperatingExpenseGarageResponseDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination: PaginationMetaDto;

  @ApiProperty({ type: Object })
  summaries: Record<string, SummaryMetric | null>;
}
