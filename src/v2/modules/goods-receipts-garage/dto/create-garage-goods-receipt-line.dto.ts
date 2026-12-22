import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { BaseCreateGoodsReceiptLineDto } from '@/v2/core/data/goods-receipts/dto/base-create-goods-receipt-line.dto';

export class CreateGarageGoodsReceiptLineDto extends BaseCreateGoodsReceiptLineDto {
  @ApiPropertyOptional({ description: 'Dòng đơn mua garage được nhận' })
  @IsOptional()
  @IsUUID()
  procurementOrderLineId?: string;

  @ApiPropertyOptional({
    default: true,
    description:
      'Hàng có hóa đơn mua (kể cả hóa đơn chưa về) hay không có hóa đơn. Dòng không có hóa đơn hạch toán ngay khi ghi sổ',
  })
  @IsOptional()
  @IsBoolean()
  hasInvoice?: boolean;
}
