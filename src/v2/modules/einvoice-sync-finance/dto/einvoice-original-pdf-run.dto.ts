import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsUUID, Matches } from 'class-validator';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Tải PDF gốc NCC theo chiều và kỳ (ngày lập hóa đơn). */
export class EinvoiceOriginalPdfRunDto {
  @ApiProperty({ enum: ['IN', 'OUT'] })
  @IsIn(['IN', 'OUT'])
  direction: 'IN' | 'OUT';

  @ApiProperty({ example: '2026-12-01' })
  @Matches(ISO_DATE, { message: 'dateFrom phải có định dạng YYYY-MM-DD' })
  dateFrom: string;

  @ApiProperty({ example: '2026-12-31' })
  @Matches(ISO_DATE, { message: 'dateTo phải có định dạng YYYY-MM-DD' })
  dateTo: string;

  @ApiPropertyOptional({
    default: false,
    description: 'Thử lại cả hóa đơn đã tải lỗi',
  })
  @IsOptional()
  @IsBoolean()
  includeFailed?: boolean;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  runId?: string;
}

export class EinvoiceOriginalPdfRunResponseDto {
  @ApiProperty({ format: 'uuid' })
  runId: string;

  @ApiProperty({ description: 'Số hóa đơn sẽ tải' })
  total: number;
}
