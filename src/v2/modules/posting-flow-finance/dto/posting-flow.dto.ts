import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { POSTING_SCOPES, type PostingScope } from '@/v2/core/posting-flow-core';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SyncPostingDto {
  @ApiProperty({ enum: POSTING_SCOPES })
  @IsIn(POSTING_SCOPES)
  sourceType: PostingScope;

  @ApiProperty({ example: '2026-12-01' })
  @Matches(DATE)
  dateFrom: string;

  @ApiProperty({ example: '2026-12-31' })
  @Matches(DATE)
  dateTo: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  ids?: string[];
}

export class ApprovePostingDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  ids: string[];

  @ApiPropertyOptional({
    description: 'Duyệt dù chứng từ nguồn đã đổi so với lúc dựng bút toán',
  })
  @IsOptional()
  @IsBoolean()
  acceptStale?: boolean;
}

export class PostingReasonDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
