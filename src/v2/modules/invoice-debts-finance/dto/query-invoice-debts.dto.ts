import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

import { TableQueryDto } from '@/common/dto/table-query.dto';

export const INVOICE_DEBT_PARTNER_TYPES = ['CUSTOMER', 'SUPPLIER'] as const;
export type InvoiceDebtPartnerType =
  (typeof INVOICE_DEBT_PARTNER_TYPES)[number];

export const INVOICE_DEBT_PAYMENT_STATUSES = [
  'paid',
  'partial',
  'unpaid',
] as const;

const PARTNER_TYPE_DOC = {
  enum: INVOICE_DEBT_PARTNER_TYPES,
  description: 'CUSTOMER: phải thu (hóa đơn bán ra); SUPPLIER: phải trả',
  default: 'CUSTOMER',
};

export class QueryInvoiceDebtsDto extends TableQueryDto {
  @ApiPropertyOptional(PARTNER_TYPE_DOC)
  @IsOptional()
  @IsIn(INVOICE_DEBT_PARTNER_TYPES)
  partner_type?: InvoiceDebtPartnerType;

  @ApiPropertyOptional({ enum: INVOICE_DEBT_PAYMENT_STATUSES })
  @IsOptional()
  @IsIn(INVOICE_DEBT_PAYMENT_STATUSES)
  payment_status?: (typeof INVOICE_DEBT_PAYMENT_STATUSES)[number];
}

export class InvoiceDebtColumnOptionsDto {
  @ApiPropertyOptional(PARTNER_TYPE_DOC)
  @IsOptional()
  @IsIn(INVOICE_DEBT_PARTNER_TYPES)
  partner_type?: InvoiceDebtPartnerType;

  @ApiPropertyOptional({ description: 'Key cột cần gợi ý, ví dụ partnerName' })
  @IsOptional()
  @IsString()
  column?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Bộ lọc của các cột khác (JSON)' })
  @IsOptional()
  @IsString()
  filters?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}
