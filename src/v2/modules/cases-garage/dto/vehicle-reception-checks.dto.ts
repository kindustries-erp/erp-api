import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { CheckResult } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import { TEMPLATE_CODE_PATTERN } from '@/v2/modules/vehicle-check-templates-garage/dto/vehicle-check-template.dto';
import {
  PhotoDamageType,
  ReceptionStage,
} from '../entities/vehicle-reception.enums';

const emptyToNull = ({ value }: { value: unknown }) =>
  value === '' ? null : value;

export class ReceptionCheckResultDto {
  @ApiProperty({ example: 'AIR_CONDITIONER' })
  @Matches(TEMPLATE_CODE_PATTERN)
  itemCode: string;

  @ApiPropertyOptional({
    enum: CheckResult,
    nullable: true,
    description: 'null = chưa kiểm',
  })
  @IsOptional()
  @Transform(emptyToNull)
  @IsIn([...Object.values(CheckResult), null])
  result?: CheckResult | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}

/** Lưu kết quả một lần kiểm (nhận hoặc giao). Chỉ hạng mục gửi lên được cập nhật. */
export class SaveReceptionChecksDto {
  @ApiProperty({ type: [ReceptionCheckResultDto] })
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => ReceptionCheckResultDto)
  items: ReceptionCheckResultDto[];

  @ApiPropertyOptional({
    description: 'Ô "Khác…" theo mã khối (gộp vào sectionNotes của phiếu)',
    example: { BELONGINGS: 'Ví da' },
  })
  @IsOptional()
  @IsObject()
  sectionNotes?: Record<string, string>;
}

/** Thông tin kèm file khi upload ảnh (multipart). */
export class UploadReceptionPhotosBodyDto {
  @ApiProperty({ enum: ReceptionStage })
  @IsIn(Object.values(ReceptionStage))
  stage: ReceptionStage;

  @ApiProperty({
    example: 'FRONT_LEFT',
    description: 'Mã góc chụp (Setting) hoặc OTHER',
  })
  @Matches(TEMPLATE_CODE_PATTERN)
  angle: string;

  @ApiPropertyOptional({ description: 'Hạng mục mà ảnh làm minh chứng' })
  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  checkId?: string | null;

  @ApiPropertyOptional({ enum: PhotoDamageType })
  @IsOptional()
  @Transform(emptyToNull)
  @IsIn([...Object.values(PhotoDamageType), null])
  damageType?: PhotoDamageType | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
