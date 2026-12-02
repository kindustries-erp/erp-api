import { CalendarEventResponseDto } from '../dto/calendar-event-response.dto';
import { CalendarEvent } from '../entities/calendar-event.entity';

/**
 * Map entity `CalendarEvent` sang `CalendarEventResponseDto`, không lộ entity ra ngoài module.
 */
export function toCalendarEventResponseDto(
  row: CalendarEvent,
  attachmentCount = 0,
): CalendarEventResponseDto {
  return {
    id: row.id,
    createdBy: row.createdBy,
    createdByName: row.createdByName ?? null,
    title: row.title,
    description: row.description ?? null,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt ? row.endAt.toISOString() : null,
    isAllDay: row.isAllDay,
    colorToken: row.colorToken,
    isCompleted: row.isCompleted,
    attachmentCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
