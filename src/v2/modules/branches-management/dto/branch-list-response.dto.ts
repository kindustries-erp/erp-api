import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import { BranchListItemDto } from './branch-response.dto';

/** Response danh sách chi nhánh chuẩn v2: `items` và `pagination`. */
export class BranchListResponseDto {
  @ApiProperty({ type: () => [BranchListItemDto] })
  items: BranchListItemDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination: PaginationMetaDto;
}
