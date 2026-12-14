import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { MAX_NETOFF_LINES } from '@/v2/core/netoff-flow-core';

export class NetoffLineDto {
  @ApiProperty({ format: 'uuid', description: 'Id dòng tiền' })
  @IsUUID()
  sourceId: string;

  @ApiProperty({ enum: ['INVOICE'] })
  @IsIn(['INVOICE'])
  targetType: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetId: string;

  @ApiProperty({ description: 'Số tiền cấn, tối đa 2 số lẻ' })
  @IsNumber({ maxDecimalPlaces: 2 })
  amount: number;
}

export class NetoffCommandDto {
  @ApiPropertyOptional({ type: [NetoffLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_NETOFF_LINES)
  @ValidateNested({ each: true })
  @Type(() => NetoffLineDto)
  lines?: NetoffLineDto[];

  @ApiPropertyOptional({
    type: [String],
    description: 'Phân bổ cần đảo trước khi ghi (đổi số tiền)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_NETOFF_LINES)
  @IsUUID('all', { each: true })
  reversalIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ReverseNetoffDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class QueryNetoffSuggestionsDto {
  @ApiPropertyOptional({
    description: 'Số HĐ, ký hiệu, đối tác, MST, diễn giải hoặc số tiền',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
