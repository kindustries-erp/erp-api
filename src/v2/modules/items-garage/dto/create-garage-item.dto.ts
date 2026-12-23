import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ExtraDataField } from '@/v2/core/platform/base/dto/extra-data.decorator';
import { GARAGE_ITEM_TYPES } from '../helpers/garage-item-code.helper';

/** Trần của cột giá `unit_price`/`purchase_price` numeric(18,2), làm tròn xuống để còn chính xác với kiểu number. */
export const GARAGE_ITEM_MAX_UNIT_PRICE = 999_999_999_999;

export class CreateGarageItemDto {
  @ApiPropertyOptional({
    description:
      'Mã hàng, duy nhất; server chuẩn hóa chữ hoa. Tạo mới để trống thì tự sinh theo `itemType` (DV-000001, phụ tùng HH-000001...)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  itemCode?: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  itemName: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  unit?: string;

  @ApiPropertyOptional({ enum: GARAGE_ITEM_TYPES })
  @IsOptional()
  @IsIn(GARAGE_ITEM_TYPES)
  itemType?: string;

  @ApiPropertyOptional({
    description: 'Dịch vụ gia công ngoài (GCN); loại khác DV luôn là false',
  })
  @IsOptional()
  @IsBoolean()
  isOutsourced?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Mã nhóm sản phẩm (vd DV-SCC, VT-PT); server chuẩn hóa chữ hoa; `null` là xóa',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  itemGroup?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Đơn giá bán; `null` là xóa giá',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(GARAGE_ITEM_MAX_UNIT_PRICE)
  unitPrice?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Giá mua (giá nhập), dùng làm giá vốn dòng báo giá; `null` là xóa giá',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(GARAGE_ITEM_MAX_UNIT_PRICE)
  purchasePrice?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Ghi đè tài khoản hàng tồn kho của nhóm hàng; `null` là theo nhóm',
  })
  @IsOptional()
  @IsUUID()
  inventoryAccountId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Ghi đè tài khoản doanh thu của nhóm hàng; `null` là theo nhóm',
  })
  @IsOptional()
  @IsUUID()
  revenueAccountId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Ghi đè tài khoản giá vốn của nhóm hàng; `null` là theo nhóm',
  })
  @IsOptional()
  @IsUUID()
  cogsAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}
