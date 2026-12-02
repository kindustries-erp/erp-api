import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FileOwnerType } from '@/v2/core/file-attachments-core';
import { CreateCalendarEventDto } from '../dto/create-calendar-event.dto';
import { UpdateCalendarEventDto } from '../dto/update-calendar-event.dto';
import { CalendarEvent } from '../entities/calendar-event.entity';
import { CalendarEventColor } from '../enums/calendar-event-color.enum';

export interface CalendarActor {
  userId: string;
  userName?: string | null;
}

/**
 * Service ghi dữ liệu cho sự kiện lịch toàn công ty (create, update, softDelete).
 */
@Injectable()
export class CalendarEventsCommandService {
  constructor(
    @InjectRepository(CalendarEvent)
    private readonly repo: Repository<CalendarEvent>,
  ) {}

  async create(
    actor: CalendarActor,
    dto: CreateCalendarEventDto,
  ): Promise<CalendarEvent> {
    const entity = this.repo.create({
      createdBy: actor.userId,
      createdByName: actor.userName ?? null,
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      startAt: new Date(dto.startAt),
      endAt: dto.endAt ? new Date(dto.endAt) : null,
      isAllDay: dto.isAllDay ?? false,
      colorToken: dto.colorToken ?? CalendarEventColor.TEAL,
      isCompleted: dto.isCompleted ?? false,
      isDeleted: false,
    });
    return this.repo.save(entity);
  }

  async update(
    id: string,
    dto: UpdateCalendarEventDto,
  ): Promise<CalendarEvent> {
    const existing = await this.repo.findOne({
      where: { id, isDeleted: false },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy sự kiện lịch');
    }

    if (dto.title !== undefined) existing.title = dto.title.trim();
    if (dto.description !== undefined) {
      existing.description = dto.description?.trim() || null;
    }
    if (dto.startAt !== undefined) existing.startAt = new Date(dto.startAt);
    if (dto.endAt !== undefined) {
      existing.endAt = dto.endAt ? new Date(dto.endAt) : null;
    }
    if (dto.isAllDay !== undefined) existing.isAllDay = dto.isAllDay;
    if (dto.colorToken !== undefined) existing.colorToken = dto.colorToken;
    if (dto.isCompleted !== undefined) existing.isCompleted = dto.isCompleted;

    return this.repo.save(existing);
  }

  /**
   * Xóa mềm sự kiện và đồng bộ xóa mềm toàn bộ file đính kèm thuộc sự kiện đó
   * để xuất hiện trong mục "Đã xóa" trên `/file-attachments` V2.
   */
  async softDelete(id: string, actorUserId: string): Promise<{ id: string }> {
    return this.repo.manager.transaction(async (manager) => {
      const eventRepo = manager.getRepository(CalendarEvent);
      const existing = await eventRepo.findOne({
        where: { id, isDeleted: false },
      });
      if (!existing) {
        throw new NotFoundException('Không tìm thấy sự kiện lịch');
      }
      existing.isDeleted = true;
      await eventRepo.save(existing);

      await manager.query(
        `UPDATE file_attachments
         SET is_deleted = true, deleted_at = now(), deleted_by = $3
         WHERE owner_type = $1 AND owner_id = $2 AND is_deleted = false`,
        [FileOwnerType.CALENDAR_EVENT, id, actorUserId],
      );

      return { id: existing.id };
    });
  }
}
