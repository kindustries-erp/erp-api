import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AbstractCalendarEventsQueryService,
  type CalendarEventWithAttachmentCount as CoreCalendarEventWithAttachmentCount,
} from '@/v2/core/calendar-events-core';
import { CalendarEvent } from '../entities/calendar-event.entity';

export type CalendarEventWithAttachmentCount =
  CoreCalendarEventWithAttachmentCount<CalendarEvent>;

/**
 * Service chỉ đọc cho sự kiện lịch toàn công ty (`isDeleted = false`).
 */
@Injectable()
export class CalendarEventsQueryService extends AbstractCalendarEventsQueryService<CalendarEvent> {
  constructor(
    @InjectRepository(CalendarEvent)
    repo: Repository<CalendarEvent>,
  ) {
    super(repo);
  }
}
