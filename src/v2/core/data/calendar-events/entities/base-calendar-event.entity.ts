import { Column } from 'typeorm';
import { CoreSoftDeletableEntity } from '../../../platform/base/entities/core-soft-deletable.entity';
import { CalendarEventColor } from '../enums/calendar-event-color.enum';

/**
 * Lõi base cho sự kiện lịch (base-only, không gắn `@Entity`).
 * Kế thừa `CoreSoftDeletableEntity`: `id`, `extra_data`, `created_at`/`updated_at`, `is_deleted`.
 */
export abstract class BaseCalendarEventEntity extends CoreSoftDeletableEntity {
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
