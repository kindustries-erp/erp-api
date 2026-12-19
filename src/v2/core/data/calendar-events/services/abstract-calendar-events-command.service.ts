import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { FileOwnerType } from '@/v2/core/platform/file-attachments';
import type {
  CalendarActor,
  CreateCalendarEventInput,
  UpdateCalendarEventInput,
} from '../contracts/calendar-event.contract';
import type { BaseCalendarEventEntity } from '../entities/base-calendar-event.entity';
import { CalendarEventColor } from '../enums/calendar-event-color.enum';

/**
 * Logic ghi sự kiện lịch dùng chung (create, update, softDelete đồng bộ `file_attachments`).
 */
export abstract class AbstractCalendarEventsCommandService<
  TEntity extends BaseCalendarEventEntity,
> {
  protected constructor(protected readonly repo: Repository<TEntity>) {}

  async create(
    actor: CalendarActor,
    dto: CreateCalendarEventInput,
  ): Promise<TEntity> {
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
    } as never) as unknown as TEntity;
    return this.repo.save(entity);
  }

  async update(id: string, dto: UpdateCalendarEventInput): Promise<TEntity> {
    const existing = await this.repo.findOne({
      where: { id, isDeleted: false } as never,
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

  async softDelete(id: string, actorUserId: string): Promise<{ id: string }> {
    return this.repo.manager.transaction(async (manager) => {
      const eventRepo = manager.getRepository(this.repo.target);
      const existing = await eventRepo.findOne({
        where: { id, isDeleted: false } as never,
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
