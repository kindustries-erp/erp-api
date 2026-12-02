import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { CalendarEventContract } from '../contracts/calendar-event.contract';
import { CalendarEventColor } from '../enums/calendar-event-color.enum';

export class BaseCalendarEventResponseDto implements CalendarEventContract {
  @ApiProperty()
  id: string;

  @ApiProperty()
  createdBy: string;

  @ApiPropertyOptional({ nullable: true })
  createdByName: string | null;

  @ApiProperty()
  title: string;

  @ApiPropertyOptional({ nullable: true })
  description: string | null;

  @ApiProperty()
  startAt: string;

  @ApiPropertyOptional({ nullable: true })
  endAt: string | null;

  @ApiProperty()
  isAllDay: boolean;

  @ApiProperty({ enum: CalendarEventColor })
  colorToken: CalendarEventColor;

  @ApiProperty()
  isCompleted: boolean;

  @ApiProperty({ description: 'Số tệp đính kèm đang hoạt động' })
  attachmentCount: number;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}
