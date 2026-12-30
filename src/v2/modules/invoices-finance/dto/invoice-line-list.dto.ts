import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import { BaseInvoiceLineResponseDto } from '@/v2/core/data/invoices';

export class InvoiceLineBranchDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;
}

/** Một dòng hàng trong bảng kê. Dòng chiết khấu có tiền âm, khác với chi tiết hóa đơn. */
export class InvoiceLineListItemDto extends BaseInvoiceLineResponseDto {
  @ApiProperty()
  invoiceId!: string;

  @ApiPropertyOptional()
  invoiceNo?: string;

  @ApiPropertyOptional()
  serialNo?: string;

  @ApiPropertyOptional({ description: 'YYYY-MM-DD' })
  invoiceDate?: string;

  @ApiProperty()
  direction!: string;

  @ApiPropertyOptional({
    description: 'Tên đối tác: bán ra là người mua, mua vào là người bán',
  })
  partner?: string;

  @ApiPropertyOptional({ description: 'MST đối tác' })
  taxCode?: string;

  @ApiProperty({ type: [String] })
  branchIds!: string[];

  @ApiProperty({ type: () => [InvoiceLineBranchDto] })
  branches!: InvoiceLineBranchDto[];

  @ApiPropertyOptional()
  taxInvoiceStatus?: number;

  @ApiProperty({
    description: 'false khi hóa đơn bị thay thế/hủy, không cộng vào tổng',
  })
  isCounted!: boolean;
}

export class InvoiceLineListResponseDto {
  @ApiProperty({ type: () => [InvoiceLineListItemDto] })
  items!: InvoiceLineListItemDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination!: PaginationMetaDto;

  @ApiProperty({ type: Object })
  summaries!: Record<string, unknown>;

  @ApiProperty({
    type: Object,
    description:
      '`excludedLines`: số dòng, số hóa đơn và tổng tiền của hóa đơn bị thay thế/hủy; `unmatchedInvoices`: số hóa đơn có tổng dòng lệch đầu hóa đơn',
  })
  extraData!: Record<string, unknown>;
}
