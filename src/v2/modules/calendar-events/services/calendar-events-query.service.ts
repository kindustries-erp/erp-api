import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FileOwnerType } from '@/v2/core/file-attachments-core';
import { QueryCalendarEventsDto } from '../dto/query-calendar-events.dto';
import { CalendarEvent } from '../entities/calendar-event.entity';

export interface CalendarEventWithAttachmentCount {
  event: CalendarEvent;
  attachmentCount: number;
}

/**
 * Service chỉ đọc cho sự kiện lịch toàn công ty (`isDeleted = false`).
 */
@Injectable()
export class CalendarEventsQueryService {
  constructor(
    @InjectRepository(CalendarEvent)
    private readonly repo: Repository<CalendarEvent>,
  ) {}

  async list(
    query: QueryCalendarEventsDto,
  ): Promise<CalendarEventWithAttachmentCount[]> {
    const qb = this.repo
      .createQueryBuilder('e')
      .where('e.isDeleted = :isDeleted', { isDeleted: false })
      .orderBy('e.startAt', 'ASC')
      .addOrderBy('e.createdAt', 'ASC');

    if (query.from) {
      qb.andWhere('e.startAt >= :from', { from: new Date(query.from) });
    }
    if (query.to) {
      qb.andWhere('e.startAt <= :to', { to: new Date(query.to) });
    }

    const events = await qb.getMany();
    if (events.length === 0) return [];

    const ids = events.map((e) => e.id);
    const countMap = await this.countAttachmentsByEventIds(ids);
    return events.map((event) => ({
      event,
      attachmentCount: countMap.get(event.id) ?? 0,
    }));
  }

  async findByIdOrThrow(id: string): Promise<CalendarEventWithAttachmentCount> {
    const event = await this.repo.findOne({
      where: { id, isDeleted: false },
    });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện lịch');
    }
    const countMap = await this.countAttachmentsByEventIds([event.id]);
    return {
      event,
      attachmentCount: countMap.get(event.id) ?? 0,
    };
  }

  private async countAttachmentsByEventIds(
    eventIds: string[],
  ): Promise<Map<string, number>> {
    if (eventIds.length === 0) return new Map();
    const rows = (await this.repo.manager.query(
      `SELECT owner_id, COUNT(*)::int AS cnt
       FROM file_attachments
       WHERE owner_type = $1 AND is_deleted = false AND owner_id = ANY($2::uuid[])
       GROUP BY owner_id`,
      [FileOwnerType.CALENDAR_EVENT, eventIds],
    )) as Array<{ owner_id: string; cnt: number }>;

    const map = new Map<string, number>();
    for (const row of rows) {
      map.set(row.owner_id, Number(row.cnt) || 0);
    }
    return map;
  }
}
