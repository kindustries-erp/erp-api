import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { TableQueryDto } from '@/common/dto/table-query.dto';
import { ASSET_CLASSES, type AssetClass } from '../fixed-assets.constants';

export class QueryFixedAssetDto extends TableQueryDto {
  @ApiPropertyOptional({ enum: ASSET_CLASSES })
  @IsOptional()
  @IsIn(ASSET_CLASSES)
  assetClass?: AssetClass;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  orderId?: string;
}

export class CreateAssetCategoryDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiProperty({ enum: ASSET_CLASSES })
  @IsIn(ASSET_CLASSES)
  assetClass: AssetClass;

  @ApiProperty({ description: 'Số tháng khấu hao hoặc phân bổ mặc định' })
  @IsInt()
  @Min(1)
  @Max(600)
  defaultMonths: number;

  @ApiPropertyOptional({
    description: 'Ngưỡng giá trị phân biệt TSCĐ và CCDC; chỉ dùng để cảnh báo',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  thresholdAmount?: number;

  @ApiPropertyOptional({ description: 'TK hao mòn, chỉ cho TSCĐ' })
  @IsOptional()
  @IsUUID()
  accumulatedAccountId?: string | null;

  @ApiPropertyOptional({ description: 'TK chi phí' })
  @IsOptional()
  @IsUUID()
  expenseAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateAssetCategoryDto extends PartialType(
  CreateAssetCategoryDto,
) {}

export class AllocationDto {
  @ApiProperty()
  @IsUUID()
  branchId: string;

  @ApiPropertyOptional({ description: 'Trống thì theo TK chi phí của thẻ' })
  @IsOptional()
  @IsUUID()
  expenseAccountId?: string | null;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(100)
  percent: number;
}

/** Thông tin mô tả, sửa được ở mọi trạng thái trừ đã thanh lý. */
export class UpdateFixedAssetDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  holderEmployeeId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  holderName?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  location?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(128)
  serialNo?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  expenseAccountId?: string;

  @ApiPropertyOptional({
    type: [AllocationDto],
    description: 'Thay toàn bộ tỷ lệ chia; mảng rỗng là 100% chi nhánh của thẻ',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations?: AllocationDto[];
}

export class PutInUseDto extends UpdateFixedAssetDto {
  @ApiProperty({ description: 'Ngày đưa vào sử dụng YYYY-MM-DD' })
  @IsDateString({ strict: true })
  inUseDate: string;

  @ApiProperty()
  @IsUUID()
  categoryId: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(600)
  months: number;
}

export class CreateOpeningAssetDto extends UpdateFixedAssetDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  declare name: string;

  @ApiPropertyOptional({ description: 'Trống thì hệ thống cấp mã' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  assetCode?: string | null;

  @ApiProperty()
  @IsUUID()
  categoryId: string;

  @ApiPropertyOptional({ description: 'Trống thì lấy chi nhánh đang chọn' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiProperty({ enum: [0, 1], description: '1 có hóa đơn, 0 không hóa đơn' })
  @IsIn([0, 1])
  invoiceFlag: 0 | 1;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  originalCost: number;

  @ApiProperty({ description: 'Tổng số tháng khấu hao' })
  @IsInt()
  @Min(1)
  @Max(600)
  months: number;

  @ApiProperty({ description: 'Số tháng đã trích tới 31/12/2026' })
  @IsInt()
  @Min(0)
  @Max(600)
  openingMonths: number;

  @ApiProperty({ description: 'Hao mòn lũy kế tới 31/12/2026' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  openingAccumulated: number;

  @ApiProperty()
  @IsDateString({ strict: true })
  inUseDate: string;
}
