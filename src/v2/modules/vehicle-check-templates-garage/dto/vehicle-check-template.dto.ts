import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import {
  CheckResult,
  CheckResultType,
  CheckTemplateKind,
  VehicleBodyType,
} from '../entities/vehicle-check-template.enums';

/** Mã cấu hình: chữ in hoa, số, gạch dưới. */
export const TEMPLATE_CODE_PATTERN = /^[A-Z0-9_]{1,50}$/;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const upperTrim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const toBool = ({ value }: { value: unknown }) =>
  value === true || value === 'true' || value === '1';

/** Tạo một dòng cấu hình (khối, hạng mục hoặc góc chụp). */
export class CreateVehicleCheckTemplateDto {
  @ApiProperty({ enum: CheckTemplateKind })
  @IsIn(Object.values(CheckTemplateKind))
  kind: CheckTemplateKind;

  @ApiPropertyOptional({ description: 'Bắt buộc với ITEM: id khối cha' })
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @ApiProperty({ example: 'AIR_CONDITIONER' })
  @Transform(upperTrim)
  @Matches(TEMPLATE_CODE_PATTERN, {
    message: 'Mã chỉ gồm chữ in hoa, số, gạch dưới (tối đa 50 ký tự)',
  })
  code: string;

  @ApiProperty({ example: 'Máy lạnh' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiPropertyOptional({
    enum: CheckResultType,
    description: 'Bắt buộc với SECTION',
  })
  @IsOptional()
  @IsIn(Object.values(CheckResultType))
  resultType?: CheckResultType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowOtherNote?: boolean;

  @ApiPropertyOptional({ enum: VehicleBodyType, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(Object.values(VehicleBodyType), { each: true })
  bodyTypes?: VehicleBodyType[];

  @ApiPropertyOptional({ example: 'ENGINE' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  icon?: string;

  @ApiPropertyOptional({ enum: CheckResult })
  @IsOptional()
  @IsIn(Object.values(CheckResult))
  defaultResult?: CheckResult;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requirePhotoWhenNg?: boolean;

  @ApiPropertyOptional({
    description: 'PHOTO_ANGLE: bắt buộc chụp khi nhận xe',
  })
  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(32000)
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Sửa dòng cấu hình. Không đổi `kind`, `parentId`, `code` (phiếu cũ đã lưu lại theo mã). */
export class UpdateVehicleCheckTemplateDto extends PartialType(
  OmitType(CreateVehicleCheckTemplateDto, [
    'kind',
    'parentId',
    'code',
  ] as const),
) {}

/** Sắp xếp lại các dòng cùng cấp: thứ tự trong `ids` là thứ tự mới. */
export class ReorderVehicleCheckTemplatesDto {
  @ApiProperty({ enum: CheckTemplateKind })
  @IsIn(Object.values(CheckTemplateKind))
  kind: CheckTemplateKind;

  @ApiPropertyOptional({ description: 'Khối cha (chỉ khi sắp hạng mục)' })
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(300)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  ids: string[];
}

export class QueryVehicleCheckTemplatesDto {
  @ApiPropertyOptional({
    enum: VehicleBodyType,
    description: 'Chỉ lấy hạng mục, góc chụp áp dụng cho kiểu xe này',
  })
  @IsOptional()
  @IsIn(Object.values(VehicleBodyType))
  bodyType?: VehicleBodyType;

  @ApiPropertyOptional({ description: 'Gồm cả dòng đang tắt (màn Setting)' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  includeInactive?: boolean;
}

export class VehicleCheckTemplateResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: CheckTemplateKind }) kind: CheckTemplateKind;
  @ApiPropertyOptional({ nullable: true }) parentId: string | null;
  @ApiProperty() code: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ enum: CheckResultType, nullable: true })
  resultType: CheckResultType | null;
  @ApiProperty() allowOtherNote: boolean;
  @ApiProperty({ enum: VehicleBodyType, isArray: true })
  bodyTypes: VehicleBodyType[];
  @ApiPropertyOptional({ nullable: true }) icon: string | null;
  @ApiPropertyOptional({ enum: CheckResult, nullable: true })
  defaultResult: CheckResult | null;
  @ApiProperty() requirePhotoWhenNg: boolean;
  @ApiProperty() isRequired: boolean;
  @ApiProperty() sortOrder: number;
  @ApiProperty() isActive: boolean;
  @ApiProperty() isSystem: boolean;
  @ApiProperty() updatedAt: string;
}

export class VehicleCheckSectionResponseDto extends VehicleCheckTemplateResponseDto {
  @ApiProperty({ type: [VehicleCheckTemplateResponseDto] })
  items: VehicleCheckTemplateResponseDto[];
}

/** Toàn bộ cấu hình: khối kèm hạng mục (đã sắp xếp) và các góc chụp. */
export class VehicleCheckTemplateTreeDto {
  @ApiProperty({ type: [VehicleCheckSectionResponseDto] })
  sections: VehicleCheckSectionResponseDto[];

  @ApiProperty({ type: [VehicleCheckTemplateResponseDto] })
  photoAngles: VehicleCheckTemplateResponseDto[];
}
