import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import { BusinessPartnerResponseDto } from './business-partner-response.dto';

/** Response danh sách đối tác chuẩn v2: `items`, `pagination`, `summaries`. */
export class BusinessPartnerListResponseDto {
  @ApiProperty({ type: () => [BusinessPartnerResponseDto] })
  items: BusinessPartnerResponseDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination: PaginationMetaDto;

  @ApiProperty({
    type: Object,
    description: 'Tổng cột số trên toàn bộ dòng khớp (thường rỗng)',
  })
  summaries: Record<string, unknown>;
}
