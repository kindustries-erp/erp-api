import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AbstractCalendarEventsCommandService,
  type CalendarActor,
} from '@/v2/core/calendar-events-core';
import { CalendarEvent } from '../entities/calendar-event.entity';

export type { CalendarActor };

/**
 * Service ghi dữ liệu cho sự kiện lịch toàn công ty (create, update, softDelete).
 */
@Injectable()
export class CalendarEventsCommandService extends AbstractCalendarEventsCommandService<CalendarEvent> {
  constructor(
    @InjectRepository(CalendarEvent)
    repo: Repository<CalendarEvent>,
  ) {
    super(repo);
  }
}
