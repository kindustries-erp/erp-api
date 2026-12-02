import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional } from 'class-validator';

export class QueryCalendarEventsDto {
  @ApiPropertyOptional({
    description: 'Thời điểm bắt đầu khoảng lọc (ISO 8601)',
    example: '2026-12-01T00:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({
    description: 'Thời điểm kết thúc khoảng lọc (ISO 8601)',
    example: '2026-12-31T23:59:59.999Z',
  })
  @IsOptional()
  @IsDateString()
  to?: string;
}
