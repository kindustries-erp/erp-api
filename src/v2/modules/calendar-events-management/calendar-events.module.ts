import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management';
import { CalendarEventsService } from './calendar-events.service';
import { CalendarEventAttachmentsController } from './controllers/calendar-event-attachments.controller';
import { CalendarEventsController } from './controllers/calendar-events.controller';
import { CalendarEvent } from './entities/calendar-event.entity';
import { CalendarEventFileOwnerPolicy } from './helpers/calendar-event-file-owner.policy';
import { CalendarEventsCommandService } from './services/calendar-events-command.service';
import { CalendarEventsQueryService } from './services/calendar-events-query.service';

@Module({
  imports: [TypeOrmModule.forFeature([CalendarEvent]), FileAttachmentsModule],
  controllers: [CalendarEventsController, CalendarEventAttachmentsController],
  providers: [
    CalendarEventsQueryService,
    CalendarEventsCommandService,
    CalendarEventsService,
    CalendarEventFileOwnerPolicy,
  ],
  exports: [CalendarEventsService],
})
export class CalendarEventsModule {}
