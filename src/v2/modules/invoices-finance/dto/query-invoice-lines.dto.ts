import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { BaseQueryInvoiceDto } from '@/v2/core/data/invoices';
import { ColumnOptionsInvoiceQueryDto } from './query-finance-invoice.dto';

/** Bảng kê dòng hàng: lọc theo chiều hóa đơn và MST đối tác, cộng các bộ lọc cột chuẩn. */
export class QueryInvoiceLinesDto extends BaseQueryInvoiceDto {}

export class ColumnOptionsInvoiceLinesDto extends ColumnOptionsInvoiceQueryDto {
  @ApiPropertyOptional({ enum: ['IN', 'OUT'] })
  @IsOptional()
  @IsIn(['IN', 'OUT'])
  direction?: string;

  @ApiPropertyOptional({ description: 'MST đối tác (bán hoặc mua)' })
  @IsOptional()
  @IsString()
  partner_tax_code?: string;
}
