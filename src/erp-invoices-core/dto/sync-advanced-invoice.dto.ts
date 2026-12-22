import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class SyncAdvancedInvoiceDto {
  @ApiProperty({
    description: 'Mã số thuế doanh nghiệp đồng bộ',
    example: '0318042459',
  })
  @IsNotEmpty()
  @IsString()
  companyTaxCode: string;

  @ApiProperty({
    description: 'Phân loại hóa đơn: purchase (mua vào) hoặc sold (bán ra)',
    enum: ['purchase', 'sold'],
  })
  @IsNotEmpty()
  @IsIn(['purchase', 'sold'])
  syncType: 'purchase' | 'sold';

  @ApiPropertyOptional({
    description:
      'Không còn tác dụng, giữ cho client cũ. Server chọn hóa đơn theo chiều và kỳ.',
    deprecated: true,
    enum: ['query', 'sco-query', 'all'],
    default: 'all',
  })
  @IsOptional()
  @IsIn(['query', 'sco-query', 'all'])
  queryType?: 'query' | 'sco-query' | 'all';

  @ApiProperty({
    description: 'Từ ngày tra cứu (YYYY-MM-DD)',
    example: '2026-09-01',
  })
  @IsNotEmpty()
  @IsDateString()
  fromDate: string;

  @ApiProperty({
    description: 'Đến ngày tra cứu (YYYY-MM-DD)',
    example: '2026-09-30',
  })
  @IsNotEmpty()
  @IsDateString()
  toDate: string;

  @ApiPropertyOptional({
    description:
      'Thử lại cả hóa đơn đã tải lỗi trước đó (pdf_source = failed). Mặc định true.',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  includeFailed?: boolean;

  @ApiPropertyOptional({
    description:
      'runId do client sinh để theo dõi tiến trình qua SSE portal/progress',
  })
  @IsOptional()
  @IsUUID()
  runId?: string;
}
