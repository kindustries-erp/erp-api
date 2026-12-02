import { Column, Entity, Index } from 'typeorm';
import { CoreSoftDeletableEntity } from '@/v2/core/base-core';
import { CalendarEventColor } from '../enums/calendar-event-color.enum';

/**
 * Sự kiện lịch dùng chung toàn công ty (bảng `calendar_events`).
 */
@Entity({ name: 'calendar_events' })
@Index('IDX_calendar_events_start_at_active', ['startAt'], {
  where: '"is_deleted" = false',
})
export class CalendarEvent extends CoreSoftDeletableEntity {
  @Column({ type: 'uuid', name: 'created_by' })
  createdBy: string;

  @Column({
    type: 'varchar',
    length: 150,
    name: 'created_by_name',
    nullable: true,
  })
  createdByName: string | null;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'timestamptz', name: 'start_at' })
  startAt: Date;

  @Column({ type: 'timestamptz', name: 'end_at', nullable: true })
  endAt: Date | null;

  @Column({ type: 'boolean', name: 'is_all_day', default: false })
  isAllDay: boolean;

  @Column({
    type: 'varchar',
    length: 32,
    name: 'color_token',
    default: CalendarEventColor.TEAL,
  })
  colorToken: CalendarEventColor;

  @Column({ type: 'boolean', name: 'is_completed', default: false })
  isCompleted: boolean;
}
