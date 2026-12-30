import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';

/** Một mặt hàng gom từ nhiều dòng (cùng mã, tên và ĐVT). */
export class InvoiceLineItemDto {
  @ApiProperty({ description: 'Khóa nhóm, không phải id trong DB' })
  id!: string;

  @ApiPropertyOptional()
  itemCode?: string;

  @ApiPropertyOptional()
  description?: string;

  @ApiPropertyOptional()
  unit?: string;

  @ApiProperty()
  quantity!: number;

  @ApiPropertyOptional({
    description: 'Bình quân theo số lượng; bỏ trống khi tổng số lượng bằng 0',
  })
  averageUnitPrice?: number;

  @ApiProperty()
  preVatAmount!: number;

  @ApiProperty()
  vatAmount!: number;

  @ApiProperty()
  totalAmount!: number;

  @ApiProperty()
  lineCount!: number;

  @ApiPropertyOptional({ description: 'Ngày hóa đơn gần nhất, YYYY-MM-DD' })
  invoiceDate?: string;
}

export class InvoiceLineItemListResponseDto {
  @ApiProperty({ type: () => [InvoiceLineItemDto] })
  items!: InvoiceLineItemDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination!: PaginationMetaDto;

  @ApiProperty({ type: Object })
  summaries!: Record<string, unknown>;
}
