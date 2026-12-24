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

import { TableQueryDto } from '@/common/dto/table-query.dto';

export const INVOICE_DEBT_PARTNER_TYPES = ['CUSTOMER', 'SUPPLIER'] as const;
export type InvoiceDebtPartnerType =
  (typeof INVOICE_DEBT_PARTNER_TYPES)[number];

export const INVOICE_DEBT_PAYMENT_STATUSES = [
  'paid',
  'partial',
  'unpaid',
] as const;

export const INVOICE_DEBT_FLAGS = ['0', '1'] as const;
export type InvoiceDebtFlag = (typeof INVOICE_DEBT_FLAGS)[number];

const INVOICE_FLAG_DOC = {
  enum: INVOICE_DEBT_FLAGS,
  description:
    'Lọc dòng sổ cái theo Y: 1 là có hóa đơn, 0 là không hóa đơn; bỏ trống là tất cả',
};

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

  @ApiPropertyOptional(INVOICE_FLAG_DOC)
  @IsOptional()
  @IsIn(INVOICE_DEBT_FLAGS)
  invoice_flag?: InvoiceDebtFlag;
}

/** Sổ chi tiết 131/331 của một đối tác. */
export class QueryLedgerDebtLinesDto {
  @ApiPropertyOptional(PARTNER_TYPE_DOC)
  @IsOptional()
  @IsIn(INVOICE_DEBT_PARTNER_TYPES)
  partner_type?: InvoiceDebtPartnerType;

  @ApiProperty({
    description:
      'Khóa `id` của dòng trong danh sách: MST, `PARTNER:<id>` hoặc `UNASSIGNED`',
  })
  @IsString()
  @MaxLength(100)
  partner_key!: string;

  @ApiPropertyOptional(INVOICE_FLAG_DOC)
  @IsOptional()
  @IsIn(INVOICE_DEBT_FLAGS)
  invoice_flag?: InvoiceDebtFlag;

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

export class InvoiceDebtColumnOptionsDto {
  @ApiPropertyOptional(PARTNER_TYPE_DOC)
  @IsOptional()
  @IsIn(INVOICE_DEBT_PARTNER_TYPES)
  partner_type?: InvoiceDebtPartnerType;

  @ApiPropertyOptional(INVOICE_FLAG_DOC)
  @IsOptional()
  @IsIn(INVOICE_DEBT_FLAGS)
  invoice_flag?: InvoiceDebtFlag;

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
