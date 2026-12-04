import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { TableQueryDto } from '@/common/dto/table-query.dto';
import { ExtraDataField } from '@/v2/core/base-core/dto/extra-data.decorator';
import { VehicleBodyType } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import {
  FUEL_LEVEL_MAX,
  ReceptionStatus,
} from '../entities/vehicle-reception.enums';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const plate = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Tạo phiếu tiếp nhận (trạng thái DRAFT). Checklist lần nhận sinh từ Setting theo `bodyType`. */
export class CreateVehicleReceptionDto {
  @ApiProperty({ enum: VehicleBodyType })
  @IsIn(Object.values(VehicleBodyType))
  bodyType: VehicleBodyType;

  @ApiPropertyOptional({ description: 'RO (cases_garage.id) nếu đã có' })
  @IsOptional()
  @IsUUID()
  caseId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  customerCode?: string | null;

  @ApiProperty({ example: 'Nguyễn Văn An' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  customerName: string;

  @ApiPropertyOptional({ example: '0909123456' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(30)
  customerPhone?: string | null;

  @ApiProperty({ example: '51H-123.45' })
  @Transform(plate)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  licensePlate: string;

  @ApiPropertyOptional({ example: 'Toyota' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  vehicleBrandName?: string | null;

  @ApiPropertyOptional({ example: 'Vios 1.5G' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  vehicleModelName?: string | null;

  @ApiPropertyOptional({ example: 45230 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9_999_999)
  odometerKm?: number | null;

  @ApiPropertyOptional({
    description: '0 = E, 1 = 1/4, 2 = 1/2, 3 = 3/4, 4 = F',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(FUEL_LEVEL_MAX)
  fuelLevel?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  customerRequest?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  advisorNotes?: string | null;

  @ApiPropertyOptional({
    description: 'Ô "Khác…" theo mã khối',
    example: { BELONGINGS: 'Ví da' },
  })
  @IsOptional()
  @IsObject()
  sectionNotes?: Record<string, string>;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  testDriveConsent?: boolean;

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}

/** Sửa header khi phiếu còn DRAFT hoặc RECEIVED. Đổi `bodyType` chỉ khi DRAFT (sinh lại checklist lần nhận). */
export class UpdateVehicleReceptionDto extends PartialType(
  CreateVehicleReceptionDto,
) {}

export class QueryVehicleReceptionDto extends TableQueryDto {
  @ApiPropertyOptional({ enum: ReceptionStatus })
  @IsOptional()
  @IsIn(Object.values(ReceptionStatus))
  declare status?: ReceptionStatus;

  @ApiPropertyOptional({ description: 'Lọc theo RO' })
  @IsOptional()
  @IsUUID()
  caseId?: string;
}

export class CancelVehicleReceptionDto {
  @ApiProperty({ example: 'Khách không sửa nữa' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}
