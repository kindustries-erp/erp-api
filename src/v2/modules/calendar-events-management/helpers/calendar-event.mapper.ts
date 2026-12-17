import { toCalendarEventResponse } from '@/v2/core/calendar-events-core';
import type { CalendarEventResponseDto } from '../dto/calendar-event-response.dto';
import type { CalendarEvent } from '../entities/calendar-event.entity';

/**
 * Map entity `CalendarEvent` sang `CalendarEventResponseDto`, không lộ entity ra ngoài module.
 */
export function toCalendarEventResponseDto(
  row: CalendarEvent,
  attachmentCount = 0,
): CalendarEventResponseDto {
  return toCalendarEventResponse(row, attachmentCount);
}
