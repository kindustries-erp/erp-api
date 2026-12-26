import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
import {
  COUNT_RESULTS,
  type CountResult,
  MOVEMENT_TYPES,
  type MovementType,
} from '../fixed-assets.constants';

export class QueryAssetMovementDto extends TableQueryDto {
  @ApiPropertyOptional({ enum: MOVEMENT_TYPES })
  @IsOptional()
  @IsIn(MOVEMENT_TYPES)
  movementType?: MovementType;
}

export class CreateAssetMovementDto {
  @ApiProperty({ enum: MOVEMENT_TYPES })
  @IsIn(MOVEMENT_TYPES)
  movementType: MovementType;

  @ApiProperty()
  @IsDateString({ strict: true })
  movementDate: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;

  @ApiPropertyOptional({ description: 'Điều chuyển: chi nhánh nhận' })
  @IsOptional()
  @IsUUID()
  toBranchId?: string;

  @ApiPropertyOptional({ description: 'Điều chuyển: người giữ mới' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  holderName?: string | null;

  @ApiPropertyOptional({ description: 'Điều chuyển: vị trí mới' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  location?: string | null;

  @ApiPropertyOptional({
    description: 'Điều chỉnh: phần tăng hoặc giảm giá gốc',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  delta?: number;

  @ApiPropertyOptional({ description: 'Điều chỉnh: tổng số tháng mới' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(600)
  months?: number;

  @ApiPropertyOptional({
    description: 'Điều chỉnh: TK đối ứng; trống là 335 hoặc 331 theo sổ',
  })
  @IsOptional()
  @IsUUID()
  offsetAccountId?: string | null;
}

export class AssetMovementResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() movementNo: string;
  @ApiProperty({ enum: MOVEMENT_TYPES }) movementType: MovementType;
  @ApiProperty() movementDate: string;
  @ApiProperty() assetId: string;
  @ApiProperty() assetCode: string;
  @ApiProperty() assetName: string;
  @ApiProperty() branchId: string;
  @ApiProperty({ nullable: true }) branchName: string | null;
  @ApiProperty({ nullable: true }) toBranchId: string | null;
  @ApiProperty({ nullable: true }) toBranchName: string | null;
  @ApiProperty() originalCost: number;
  @ApiProperty() accumulated: number;
  @ApiProperty() delta: number;
  @ApiProperty() reason: string;
  @ApiProperty() status: string;
  @ApiProperty({ nullable: true }) cancelReason: string | null;
  @ApiProperty() createdAt: Date;
}

export class CreateAssetCountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiProperty()
  @IsDateString({ strict: true })
  countDate: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}

export class CountLineInputDto {
  @ApiProperty()
  @IsUUID()
  id: string;

  @ApiPropertyOptional({ enum: COUNT_RESULTS, nullable: true })
  @IsOptional()
  @IsIn(COUNT_RESULTS)
  result?: CountResult | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class SaveCountLinesDto {
  @ApiProperty({ type: [CountLineInputDto] })
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => CountLineInputDto)
  lines: CountLineInputDto[];
}

export class AssetCountResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() countNo: string;
  @ApiProperty() countDate: string;
  @ApiProperty() branchId: string;
  @ApiProperty({ nullable: true }) branchName: string | null;
  @ApiProperty() status: string;
  @ApiProperty({ nullable: true }) note: string | null;
  @ApiProperty() total: number;
  @ApiProperty() counted: number;
  @ApiProperty() missing: number;
  @ApiProperty() damaged: number;
  @ApiProperty() createdAt: Date;
}

export class AssetCountLineResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() assetId: string;
  @ApiProperty() assetCode: string;
  @ApiProperty() assetName: string;
  @ApiProperty() assetStatus: string;
  @ApiProperty({ nullable: true }) holderName: string | null;
  @ApiProperty({ nullable: true }) location: string | null;
  @ApiProperty() remaining: number;
  @ApiProperty({ nullable: true, enum: COUNT_RESULTS })
  result: CountResult | null;
  @ApiProperty({ nullable: true }) note: string | null;
}

export class AssetCountDetailResponseDto extends AssetCountResponseDto {
  @ApiProperty({ type: [AssetCountLineResponseDto] })
  lines: AssetCountLineResponseDto[];
}
