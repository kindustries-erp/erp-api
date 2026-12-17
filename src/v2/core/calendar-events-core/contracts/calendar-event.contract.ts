import type { CalendarEventColor } from '../enums/calendar-event-color.enum';

export interface CalendarActor {
  userId: string;
  userName?: string | null;
}

export interface CalendarEventContract {
  id: string;
  createdBy: string;
  createdByName: string | null;
  title: string;
  description: string | null;
  startAt: string;
  endAt: string | null;
  isAllDay: boolean;
  colorToken: CalendarEventColor;
  isCompleted: boolean;
  attachmentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEventQueryInput {
  from?: string;
  to?: string;
}

export interface CreateCalendarEventInput {
  title: string;
  description?: string | null;
  startAt: string;
  endAt?: string | null;
  isAllDay?: boolean;
  colorToken?: CalendarEventColor;
  isCompleted?: boolean;
}

export type UpdateCalendarEventInput = Partial<CreateCalendarEventInput>;
