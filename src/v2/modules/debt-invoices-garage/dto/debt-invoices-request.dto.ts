import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { FlowCommandDto } from '@/v2/core/flows/base';

/** Trần một lần cấn; một phiếu chỉ có vài khoản và vài hóa đơn. */
export const MAX_DEBT_INVOICE_LINES = 100;

export class DebtInvoiceLineInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  invoiceId: string;

  @ApiProperty({ format: 'uuid', description: 'Khoản nợ garage' })
  @IsUUID()
  debtId: string;

  @ApiProperty({ description: 'Số tiền cấn, tối đa 2 số lẻ' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
}

export class AllocateDebtInvoicesDto extends FlowCommandDto {
  @ApiProperty({ type: [DebtInvoiceLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_DEBT_INVOICE_LINES)
  @ValidateNested({ each: true })
  @Type(() => DebtInvoiceLineInputDto)
  lines: DebtInvoiceLineInputDto[];
}

export class ReverseDebtInvoicesDto extends FlowCommandDto {
  @ApiProperty({ type: [String], description: 'Id các lần cấn cần gỡ' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_DEBT_INVOICE_LINES)
  @IsUUID('all', { each: true })
  allocationIds: string[];
}

export class QueryDebtInvoiceCandidatesDto {
  @ApiPropertyOptional({
    description: 'Số HĐ, ký hiệu, đối tác, MST, diễn giải hoặc số tiền',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number;
}
