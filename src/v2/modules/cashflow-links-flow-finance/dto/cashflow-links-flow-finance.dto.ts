import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { FlowCommandDto } from '@/v2/core/flows/base';
import { MAX_CASHFLOW_LINK_PAIRS } from '@/v2/core/flows/cashflow-links';

class LinkCommandDto extends FlowCommandDto {
  @ApiPropertyOptional({ enum: ['MANUAL', 'SUGGESTION'], default: 'MANUAL' })
  @IsOptional()
  @IsIn(['MANUAL', 'SUGGESTION'])
  linkSource?: 'MANUAL' | 'SUGGESTION';
}

/** Một dòng tiền ↔ nhiều hóa đơn. */
export class LinkInvoicesToVoucherDto extends LinkCommandDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_CASHFLOW_LINK_PAIRS)
  @IsUUID('all', { each: true })
  invoiceIds: string[];
}

/** Một hóa đơn ↔ nhiều dòng tiền. */
export class LinkVouchersToInvoiceDto extends LinkCommandDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_CASHFLOW_LINK_PAIRS)
  @IsUUID('all', { each: true })
  voucherIds: string[];
}

export class QueryInvoiceSuggestionsDto {
  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({
    description: 'Số HĐ, ký hiệu, đối tác, MST, diễn giải hoặc số tiền',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
