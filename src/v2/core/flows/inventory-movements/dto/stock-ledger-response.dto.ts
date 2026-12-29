import {
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';

export class StockBalanceItemDto {
  @ApiProperty() id: string;
  @ApiPropertyOptional({ nullable: true, type: String }) branchId:
    | string
    | null;
  @ApiProperty() itemCode: string;
  @ApiProperty() itemName: string;
  @ApiProperty() unit: string;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Loại hàng, lấy từ danh mục khi ledger có itemCatalog',
  })
  itemType?: string | null;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Nhóm sản phẩm, lấy từ danh mục khi ledger có itemCatalog',
  })
  itemGroup?: string | null;
  @ApiProperty() qtyOnHand: number;
  @ApiProperty() avgCost: number;
  @ApiProperty() inventoryValue: number;
  @ApiProperty({ description: 'Nhập cộng dồn toàn thời gian' })
  qtyReceived: number;
  @ApiProperty({ description: 'Xuất cộng dồn toàn thời gian' })
  qtyIssued: number;
  @ApiProperty({ description: 'Điều chỉnh cộng dồn, có dấu' })
  qtyAdjusted: number;
  @ApiProperty() updatedAt: Date;
}

export class StockBalanceSummaryDto {
  @ApiProperty() total: number;
  @ApiProperty() pageSubtotal: number;
  @ApiProperty() cumulative: number;
}

export class StockBalanceExtraDataDto {
  @ApiProperty({ description: 'Số mã theo từng tab, bỏ qua lọc tab' })
  tabCounts: Record<string, number>;
}

export class StockBalanceListResponseDto {
  @ApiProperty({ type: [StockBalanceItemDto] }) items: StockBalanceItemDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination: PaginationMetaDto;
  @ApiProperty({
    description: 'Tổng toàn bộ và subtotal trang theo từng chỉ số',
    type: 'object',
    additionalProperties: { $ref: getSchemaPath(StockBalanceSummaryDto) },
  })
  summaries: Record<string, StockBalanceSummaryDto>;
  @ApiProperty({ type: StockBalanceExtraDataDto })
  extraData: StockBalanceExtraDataDto;
}

export class StockBalanceStatsResponseDto {
  @ApiProperty({ description: 'Số mã hàng toàn bộ bảng tồn' }) total: number;
  @ApiProperty({
    description: 'Số mã theo tình trạng tồn (`stockState`), khóa theo tab',
    type: 'object',
    additionalProperties: {
      type: 'object',
      additionalProperties: { type: 'number' },
    },
  })
  groups: { stockState: Record<string, number> };
  @ApiProperty({
    description: 'Tổng tồn (`qtyOnHand`) và trị giá tồn (`inventoryValue`)',
    type: 'object',
    additionalProperties: { type: 'number' },
  })
  metrics: { qtyOnHand: number; inventoryValue: number };
}

export class StockTransactionItemDto {
  @ApiProperty() id: string;
  @ApiProperty() transactionDate: Date;
  @ApiProperty() transactionType: string;
  @ApiProperty() documentType: string;
  @ApiProperty() documentId: string;
  @ApiPropertyOptional({ description: 'Mã số chứng từ (Số phiếu)' })
  documentNo?: string;
  @ApiPropertyOptional({ nullable: true, type: String })
  warehouseId?: string | null;
  @ApiProperty() qtyIn: number;
  @ApiProperty() qtyOut: number;
  @ApiProperty() unitCost: number;
  @ApiPropertyOptional({ description: 'Thành tiền giao dịch' })
  totalAmount?: number;
  @ApiPropertyOptional({ description: 'Số lượng tồn lũy kế sau dòng này' })
  balanceQty?: number;
  @ApiPropertyOptional({ description: 'Giá trị tồn lũy kế sau dòng này' })
  balanceValue?: number;
  @ApiPropertyOptional({ description: 'Thời điểm tạo giao dịch' })
  createdAt?: Date;
}

export class StockTransactionListResponseDto {
  @ApiProperty({ type: [StockTransactionItemDto] })
  items: StockTransactionItemDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination: PaginationMetaDto;
}
