import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { CalendarEventColor } from '../enums/calendar-event-color.enum';

export class CreateCalendarEventDto {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiProperty({ example: '2026-12-02T09:00:00.000+07:00' })
  @IsDateString()
  startAt: string;

  @ApiPropertyOptional({ example: '2026-12-02T10:30:00.000+07:00' })
  @IsOptional()
  @IsDateString()
  endAt?: string | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isAllDay?: boolean;

  @ApiPropertyOptional({
    enum: CalendarEventColor,
    default: CalendarEventColor.TEAL,
  })
  @IsOptional()
  @IsEnum(CalendarEventColor)
  colorToken?: CalendarEventColor;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isCompleted?: boolean;
}
