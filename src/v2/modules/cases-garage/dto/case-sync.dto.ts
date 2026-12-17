import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, Matches } from 'class-validator';

export const CASE_SYNC_SCOPES = [
  'all',
  'cases',
  'gross-profit',
  'case-details',
] as const;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Đồng bộ mọi chi nhánh. Đủ `from`, `to` thì chạy theo từng tháng. */
export class StartCaseSyncDto {
  @ApiProperty({ enum: CASE_SYNC_SCOPES })
  @IsIn(CASE_SYNC_SCOPES)
  scope: (typeof CASE_SYNC_SCOPES)[number];

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @Matches(DAY, { message: 'from phải theo dạng YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-06-30' })
  @IsOptional()
  @Matches(DAY, { message: 'to phải theo dạng YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  includeDetails?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  forceDetails?: boolean;
}
