import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationDto } from '@/common/dto/pagination.dto';
import { ExtraDataField } from '@/v2/core/base-core';
import {
  CLASSIFICATION_DIRECTIONS,
  type AccountRef,
  type ClassificationDirection,
  type ClassificationScope,
} from '../contracts/chart-of-accounts-core.contract';

/** `scope` không nhận từ client: mỗi module khóa phạm vi của mình trong code. */
export class CreateClassificationRuleDto {
  @ApiProperty({ enum: CLASSIFICATION_DIRECTIONS })
  @IsIn(CLASSIFICATION_DIRECTIONS)
  direction: ClassificationDirection;

  @ApiProperty({ description: 'Mã phân loại, `*` = mặc định' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  classificationCode: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  debitAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  creditAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  vatAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}

export class UpdateClassificationRuleDto extends PartialType(
  CreateClassificationRuleDto,
) {}

export class QueryClassificationRuleDto extends PaginationDto {
  @ApiPropertyOptional({ enum: CLASSIFICATION_DIRECTIONS })
  @IsOptional()
  @IsIn(CLASSIFICATION_DIRECTIONS)
  direction?: ClassificationDirection;
}

export class ClassificationRuleResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() scope: ClassificationScope;
  @ApiProperty() direction: ClassificationDirection;
  @ApiProperty() classificationCode: string;
  @ApiProperty({ nullable: true }) debitAccount: AccountRef | null;
  @ApiProperty({ nullable: true }) creditAccount: AccountRef | null;
  @ApiProperty({ nullable: true }) vatAccount: AccountRef | null;
  @ApiProperty({ nullable: true }) note: string | null;
  @ApiProperty() isActive: boolean;
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}
