import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import {
  StockVoucherLineResponseDto,
  StockVoucherListItemResponseDto,
} from '@/v2/core/flows/inventory-movements';

/** Loại chứng từ nguồn của phiếu xuất kho Garage. Phiếu tạo tay không có nguồn. */
export const GARAGE_ISSUE_SOURCE_CASE = 'GARAGE_CASE';

/** Lý do phiếu xuất sinh từ chứng từ nguồn còn nằm ở nháp. */
export const GARAGE_ISSUE_PENDING_REASONS = [
  'INSUFFICIENT_STOCK',
  'STOCK_IN_OTHER_WAREHOUSE',
  'ITEM_NOT_IN_CATALOG',
] as const;
export type GarageIssuePendingReason =
  (typeof GARAGE_ISSUE_PENDING_REASONS)[number];

/** Chi tiết kèm lý do chờ, lưu trong `extraData.pending` của phiếu xuất. */
export class GarageIssuePendingDto {
  @ApiProperty({ enum: GARAGE_ISSUE_PENDING_REASONS })
  reason: GarageIssuePendingReason;

  @ApiProperty({ type: [String], description: 'Các mã hàng gây chờ' })
  itemCodes: string[];
}

/** Dòng danh sách phiếu xuất: thêm nguồn và trạng thái chờ. Hệ thống ghi, client chỉ đọc. */
export class GarageIssueListItemResponseDto extends StockVoucherListItemResponseDto {
  @ApiPropertyOptional({ nullable: true, type: String })
  sourceType: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  sourceId: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  sourceCode: string | null;

  @ApiPropertyOptional({ nullable: true, enum: GARAGE_ISSUE_PENDING_REASONS })
  pendingReason: GarageIssuePendingReason | null;

  @ApiProperty({ type: [String] })
  pendingItemCodes: string[];
}

export class GarageIssueResponseDto extends GarageIssueListItemResponseDto {
  @ApiProperty({ type: [StockVoucherLineResponseDto] })
  lines: StockVoucherLineResponseDto[];
}

export class GarageIssueListResponseDto {
  @ApiProperty({ type: [GarageIssueListItemResponseDto] })
  items: GarageIssueListItemResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  pagination: PaginationMetaDto;
}
