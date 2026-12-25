import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BaseGoodsReceiptLineResponseDto,
  BaseGoodsReceiptResponseDto,
} from '@/v2/core/data/goods-receipts/dto/base-goods-receipt-response.dto';

export class GarageGoodsReceiptLineResponseDto extends BaseGoodsReceiptLineResponseDto {
  @ApiPropertyOptional()
  procurementOrderLineId?: string;

  @ApiProperty({ description: 'Hàng có hóa đơn mua hay không' })
  hasInvoice: boolean;
}

export class GarageGoodsReceiptResponseDto extends BaseGoodsReceiptResponseDto {
  @ApiPropertyOptional()
  paymentStatus?: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  warehouseId?: string | null;

  @ApiPropertyOptional()
  garageProcurementOrderId?: string;

  @ApiPropertyOptional({ description: 'Số đơn mua nguồn' })
  garageProcurementOrderNo?: string;

  @ApiPropertyOptional({ description: 'Tổng tiền của đơn mua nguồn' })
  orderTotalAmount?: number;

  @ApiPropertyOptional({
    description:
      'Phiếu đã nhập kho còn hoàn nhập được (hàng chưa xuất/điều chỉnh)',
  })
  reversible?: boolean;

  @ApiPropertyOptional({ description: 'Lý do không hoàn nhập được' })
  reverseBlockedReason?: string;

  @ApiPropertyOptional({ type: [GarageGoodsReceiptLineResponseDto] })
  declare lines?: GarageGoodsReceiptLineResponseDto[];
}
