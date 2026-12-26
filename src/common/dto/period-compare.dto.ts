import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsOptional, Length } from 'class-validator';

/** Kỳ báo cáo và kỳ so sánh, ngày giờ VN dạng `YYYY-MM-DD`, gồm cả hai đầu. */
export class PeriodCompareDto {
  @ApiProperty({ example: '2026-12-01' })
  @IsISO8601({ strict: true })
  @Length(10, 10)
  date_from: string;

  @ApiProperty({ example: '2026-12-26' })
  @IsISO8601({ strict: true })
  @Length(10, 10)
  date_to: string;

  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Length(10, 10)
  compare_from?: string;

  @ApiPropertyOptional({ example: '2026-11-26' })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Length(10, 10)
  compare_to?: string;
}
