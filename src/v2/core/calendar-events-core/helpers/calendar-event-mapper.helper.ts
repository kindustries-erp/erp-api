import type { CalendarEventContract } from '../contracts/calendar-event.contract';
import type { BaseCalendarEventEntity } from '../entities/base-calendar-event.entity';

/**
 * Map entity kế thừa `BaseCalendarEventEntity` sang contract DTO response.
 */
export function toCalendarEventResponse<
  TEntity extends BaseCalendarEventEntity,
>(row: TEntity, attachmentCount = 0): CalendarEventContract {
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
