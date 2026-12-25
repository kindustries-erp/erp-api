import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PaginationDto } from '@/common/dto/pagination.dto';
import { ExtraDataField } from '@/v2/core/platform/base/dto/extra-data.decorator';
import {
  GARAGE_WAREHOUSE_PURPOSES,
  type GarageWarehousePurpose,
} from '../entities/garage-warehouse.entity';

/** Mục đích người dùng chọn được; kho đang chuyển do hệ thống tạo. */
export const EDITABLE_WAREHOUSE_PURPOSES = [
  'MAIN',
  'WORKSHOP',
  'DEFECT',
] as const;

export class CreateGarageWarehouseDto {
  @ApiProperty()
  @IsUUID()
  branchId: string;

  @ApiProperty({
    description:
      'Mã kho, duy nhất trong chi nhánh; server chuẩn hóa chữ hoa (vd `KX`).',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(32)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, {
    message: 'Mã kho chỉ gồm chữ không dấu, số, gạch nối và gạch dưới',
  })
  code: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  name: string;

  @ApiProperty({ enum: EDITABLE_WAREHOUSE_PURPOSES })
  @IsIn(EDITABLE_WAREHOUSE_PURPOSES)
  purpose: (typeof EDITABLE_WAREHOUSE_PURPOSES)[number];

  @ApiPropertyOptional({
    description: 'Kho nhận hàng mặc định của chi nhánh; chỉ kho chính',
  })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  note?: string | null;

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}

/** Chi nhánh của kho không đổi được: tồn và chứng từ của kho thuộc chi nhánh đó. */
export class UpdateGarageWarehouseDto extends PartialType(
  OmitType(CreateGarageWarehouseDto, ['branchId'] as const),
) {}

export class QueryGarageWarehouseDto extends PaginationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: GARAGE_WAREHOUSE_PURPOSES })
  @IsOptional()
  @IsIn(GARAGE_WAREHOUSE_PURPOSES)
  purpose?: GarageWarehousePurpose;

  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  isActive?: string;
}

/** Hình dạng dữ liệu trả ra API. Không trả entity trực tiếp. */
export class GarageWarehouseResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() branchId: string;
  @ApiPropertyOptional({ nullable: true }) branchName: string | null;
  @ApiProperty() code: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: GARAGE_WAREHOUSE_PURPOSES })
  purpose: GarageWarehousePurpose;
  @ApiProperty() isDefault: boolean;
  @ApiProperty() isActive: boolean;
  @ApiPropertyOptional({ nullable: true }) note: string | null;
  @ApiProperty({ description: 'Số mã hàng đang có tồn trong kho' })
  itemCount: number;
  @ApiProperty({ description: 'Tổng số lượng đang có trong kho' })
  qtyOnHand: number;
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}
