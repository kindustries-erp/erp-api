import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { BaseQueryInvoiceDto } from '@/v2/core/invoices-core';

export class QueryFinanceInvoiceDto extends BaseQueryInvoiceDto {}

export class ColumnOptionsInvoiceQueryDto {
  @ApiProperty({ description: 'Tên cột cần lấy danh sách giá trị phân biệt' })
  @IsString()
  @IsNotEmpty()
  column!: string;

  @ApiPropertyOptional({ description: 'Từ khóa tìm kiếm giá trị cột' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number = 20;

  @ApiPropertyOptional({ description: 'JSON bộ lọc của các cột khác' })
  @IsOptional()
  @IsString()
  filters?: string;
}

export { QueryFinanceInvoiceDto as QueryInvoiceDto };
