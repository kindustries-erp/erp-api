import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { EffectiveGarageItemAccounts } from '../helpers/garage-item-account.resolver';

/** Hình dạng dữ liệu trả ra API. Không trả entity trực tiếp. */
export class GarageItemResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;

  @ApiProperty()
  itemCode: string;

  @ApiProperty()
  itemName: string;

  @ApiPropertyOptional()
  unit?: string;

  @ApiPropertyOptional()
  itemType?: string;

  @ApiProperty({ description: 'Dịch vụ gia công ngoài (GCN)' })
  isOutsourced: boolean;

  @ApiProperty({
    description: 'Món chỉ có trên hóa đơn, không vào kho thật',
  })
  isInvoiceOnly: boolean;

  @ApiPropertyOptional({ nullable: true, description: 'Nhóm sản phẩm' })
  itemGroup: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Đơn giá bán' })
  unitPrice: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Giá mua (giá nhập), dùng làm giá vốn',
  })
  purchasePrice: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Tài khoản hàng tồn kho ghi đè trên mã hàng',
  })
  inventoryAccountId: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Tài khoản doanh thu ghi đè trên mã hàng',
  })
  revenueAccountId: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Tài khoản giá vốn ghi đè trên mã hàng',
  })
  cogsAccountId: string | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description:
      'Tài khoản hiệu lực: ghi đè trên mã hàng trước, nhóm hàng sau. `sources` cho biết nguồn (ITEM/GROUP/null).',
  })
  effectiveAccounts: EffectiveGarageItemAccounts;

  @ApiProperty()
  source: string;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
