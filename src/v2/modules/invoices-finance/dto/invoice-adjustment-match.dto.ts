import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { FlowCommandDto } from '@/v2/core/flows/base';
import {
  MATCH_BASES,
  type MatchBasis,
  NO_MATCH_REASONS,
  type NoMatchReason,
} from '../helpers/invoice-adjustment-match.engine';

/** Số cặp tối đa trong một lần ghép. */
export const MAX_MATCH_PAIRS = 200;

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class AdjustmentMatchPairDto {
  @ApiProperty({ format: 'uuid', description: 'Hóa đơn điều chỉnh' })
  @IsUUID()
  adjustingInvoiceId!: string;

  @ApiProperty({ format: 'uuid', description: 'Hóa đơn gốc' })
  @IsUUID()
  originalInvoiceId!: string;

  @ApiPropertyOptional({ enum: MATCH_BASES, default: 'MANUAL' })
  @IsOptional()
  @IsIn(MATCH_BASES)
  basis?: MatchBasis;
}

export class MatchAdjustmentsDto extends FlowCommandDto {
  @ApiProperty({ type: [AdjustmentMatchPairDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_MATCH_PAIRS)
  @ValidateNested({ each: true })
  @Type(() => AdjustmentMatchPairDto)
  pairs!: AdjustmentMatchPairDto[];
}

export class CancelAdjustmentMatchDto extends FlowCommandDto {
  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Cần nhập lý do bỏ ghép' })
  @MaxLength(500)
  reason!: string;
}

export class QueryMatchSuggestionsDto {
  @ApiPropertyOptional({ enum: ['IN', 'OUT'] })
  @IsOptional()
  @IsIn(['IN', 'OUT'])
  direction?: 'IN' | 'OUT';

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  partner_tax_code?: string;
}

export class QueryMatchCandidatesDto {
  @ApiProperty({ format: 'uuid', description: 'Hóa đơn điều chỉnh cần ghép' })
  @IsUUID()
  adjusting_id!: string;

  @ApiPropertyOptional({ description: 'Số HĐ, ký hiệu hoặc người mua' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

/** Hóa đơn trong màn hình ghép. */
export class MatchInvoiceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['IN', 'OUT'] })
  direction!: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiPropertyOptional()
  serialNo?: string;

  @ApiProperty()
  invoiceDate!: string;

  @ApiPropertyOptional()
  partnerName?: string;

  @ApiPropertyOptional()
  partnerTaxCode?: string;

  @ApiProperty()
  totalAmount!: number;

  @ApiProperty({ description: 'Tổng các điều chỉnh đã ghép trước đó' })
  adjustmentAmount!: number;

  @ApiProperty()
  effectiveAmount!: number;

  @ApiProperty({ description: 'Đã thu/chi' })
  netOffAmount!: number;
}

export class MatchSuggestionDto {
  @ApiProperty({ type: MatchInvoiceDto })
  adjusting!: MatchInvoiceDto;

  @ApiPropertyOptional({ type: MatchInvoiceDto })
  original?: MatchInvoiceDto;

  @ApiPropertyOptional({ enum: MATCH_BASES })
  basis?: MatchBasis;

  @ApiPropertyOptional({ enum: NO_MATCH_REASONS })
  reason?: NoMatchReason;

  @ApiPropertyOptional({ description: 'Số hóa đơn gốc nêu trên hóa đơn' })
  relatedInvoiceNo?: string;

  @ApiPropertyOptional()
  relatedSerialNo?: string;
}
