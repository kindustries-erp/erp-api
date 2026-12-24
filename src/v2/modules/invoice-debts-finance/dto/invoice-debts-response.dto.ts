import { ApiProperty } from '@nestjs/swagger';

import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import {
  SUMMARIES_SWAGGER_SCHEMA,
  SummaryMetricDto,
} from '@/common/dto/summary-metric.dto';

export class InvoiceDebtRowDto {
  @ApiProperty({
    description: 'MST, hoặc `NAME:<tên>` khi đối tác không có MST',
  })
  id!: string;

  @ApiProperty({ nullable: true, type: String })
  taxCode!: string | null;

  @ApiProperty({ nullable: true, type: String })
  partnerName!: string | null;

  @ApiProperty()
  invoiceCount!: number;

  @ApiProperty({ description: 'Tổng hóa đơn sau điều chỉnh' })
  totalAmount!: number;

  @ApiProperty({ description: 'Đã thu hoặc đã trả qua cấn trừ còn hiệu lực' })
  paidAmount!: number;

  @ApiProperty({ description: 'Còn phải thu hoặc phải trả' })
  balanceAmount!: number;

  @ApiProperty({ nullable: true, type: Number })
  maxAgingDays!: number | null;

  @ApiProperty({ nullable: true, type: String })
  lastInvoiceDate!: string | null;
}

export class InvoiceDebtListResponseDto {
  @ApiProperty({ type: [InvoiceDebtRowDto] })
  items!: InvoiceDebtRowDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination!: PaginationMetaDto;

  @ApiProperty(SUMMARIES_SWAGGER_SCHEMA)
  summaries!: Record<string, SummaryMetricDto | null>;
}
