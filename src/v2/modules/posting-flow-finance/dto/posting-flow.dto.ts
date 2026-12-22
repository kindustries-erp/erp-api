import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsUUID,
  Matches,
} from 'class-validator';
import { FlowCommandDto } from '@/v2/core/flows/base';
import { POSTING_SCOPES, type PostingScope } from '@/v2/core/flows/posting';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SyncPostingDto extends FlowCommandDto {
  @ApiProperty({ enum: POSTING_SCOPES })
  @IsIn(POSTING_SCOPES)
  scope: PostingScope;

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

export class ApprovePostingDto extends FlowCommandDto {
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
