import { Injectable } from '@nestjs/common';
import { CalendarEventResponseDto } from './dto/calendar-event-response.dto';
import { CreateCalendarEventDto } from './dto/create-calendar-event.dto';
import { QueryCalendarEventsDto } from './dto/query-calendar-events.dto';
import { UpdateCalendarEventDto } from './dto/update-calendar-event.dto';
import { toCalendarEventResponseDto } from './helpers/calendar-event.mapper';
import {
  CalendarActor,
  CalendarEventsCommandService,
} from './services/calendar-events-command.service';
import { CalendarEventsQueryService } from './services/calendar-events-query.service';

/**
 * Facade điều phối nghiệp vụ Lịch sự kiện toàn công ty.
 */
@Injectable()
export class CalendarEventsService {
  constructor(
    private readonly queryService: CalendarEventsQueryService,
    private readonly commandService: CalendarEventsCommandService,
  ) {}

  async list(
    query: QueryCalendarEventsDto,
  ): Promise<CalendarEventResponseDto[]> {
    const rows = await this.queryService.list(query);
    return rows.map(({ event, attachmentCount }) =>
      toCalendarEventResponseDto(event, attachmentCount),
    );
  }

  async detail(id: string): Promise<CalendarEventResponseDto> {
    const { event, attachmentCount } =
      await this.queryService.findByIdOrThrow(id);
    return toCalendarEventResponseDto(event, attachmentCount);
  }

  async create(
    actor: CalendarActor,
    dto: CreateCalendarEventDto,
  ): Promise<CalendarEventResponseDto> {
    const created = await this.commandService.create(actor, dto);
    return toCalendarEventResponseDto(created, 0);
  }

  async update(
    id: string,
    dto: UpdateCalendarEventDto,
  ): Promise<CalendarEventResponseDto> {
    await this.commandService.update(id, dto);
    const { event, attachmentCount } =
      await this.queryService.findByIdOrThrow(id);
    return toCalendarEventResponseDto(event, attachmentCount);
  }

  async remove(id: string, actorUserId: string): Promise<{ id: string }> {
    return this.commandService.softDelete(id, actorUserId);
  }
}
