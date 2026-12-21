import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PaginationDto } from '@/common/dto/pagination.dto';
import { ExtraDataField } from '@/v2/core/platform/base/dto/extra-data.decorator';

/** Mã nhóm: chữ, số, gạch nối, gạch dưới (vd `DV-SCC`, `VT-PT`). */
export const GARAGE_ITEM_GROUP_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export class CreateGarageItemGroupDto {
  @ApiProperty({
    description:
      'Mã nhóm, duy nhất; server chuẩn hóa chữ hoa. Khớp `itemGroup` của mã hàng.',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(32)
  @Matches(GARAGE_ITEM_GROUP_CODE_PATTERN, {
    message: 'groupCode chỉ gồm chữ, số, gạch nối và gạch dưới',
  })
  groupCode: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  groupName: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Tài khoản hàng tồn kho (tài khoản gốc, vd 1561)',
  })
  @IsOptional()
  @IsUUID()
  inventoryAccountId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Tài khoản doanh thu (tài khoản gốc, vd 5111)',
  })
  @IsOptional()
  @IsUUID()
  revenueAccountId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Tài khoản giá vốn (tài khoản gốc, vd 632)',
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

export class UpdateGarageItemGroupDto extends PartialType(
  CreateGarageItemGroupDto,
) {}

export class QueryGarageItemGroupDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsString()
  isActive?: string;
}

/** Hình dạng dữ liệu trả ra API. Không trả entity trực tiếp. */
export class GarageItemGroupResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() groupCode: string;
  @ApiProperty() groupName: string;
  @ApiPropertyOptional({ nullable: true }) inventoryAccountId: string | null;
  @ApiPropertyOptional({ nullable: true }) revenueAccountId: string | null;
  @ApiPropertyOptional({ nullable: true }) cogsAccountId: string | null;
  @ApiProperty() isActive: boolean;
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}
