import { Entity, Index } from 'typeorm';
import { BaseCalendarEventEntity } from '@/v2/core/calendar-events-core';

/**
 * Sự kiện lịch dùng chung toàn công ty (bảng `calendar_events_management`).
 */
@Entity({ name: 'calendar_events_management' })
@Index('IDX_calendar_events_management_start_at_active', ['startAt'], {
  where: '"is_deleted" = false',
})
export class CalendarEvent extends BaseCalendarEventEntity {}
