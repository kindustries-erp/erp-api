import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { FileOwnerRegistry } from '@/v2/core/platform/file-attachments';
import { FileAttachmentsService } from '@/v2/modules/file-attachments-management';
import { CalendarEventsService } from './calendar-events.service';
import { CalendarEventAttachmentsController } from './controllers/calendar-event-attachments.controller';
import { CalendarEventsController } from './controllers/calendar-events.controller';
import { CalendarEvent } from './entities/calendar-event.entity';
import { CalendarEventFileOwnerPolicy } from './helpers/calendar-event-file-owner.policy';
import { CalendarEventsCommandService } from './services/calendar-events-command.service';
import { CalendarEventsQueryService } from './services/calendar-events-query.service';

describe('CalendarEventsModule DI', () => {
  it('khởi tạo đầy đủ controller, service và owner policy', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        CalendarEventsController,
        CalendarEventAttachmentsController,
      ],
      providers: [
        CalendarEventsQueryService,
        CalendarEventsCommandService,
        CalendarEventsService,
        CalendarEventFileOwnerPolicy,
        {
          provide: getRepositoryToken(CalendarEvent),
          useValue: {},
        },
        {
          provide: FileOwnerRegistry,
          useValue: { register: jest.fn() },
        },
        {
          provide: FileAttachmentsService,
          useValue: {},
        },
      ],
    })
      .overrideGuard(CoreRbacGuard)
      .useValue({ canActivate: () => true })
      .compile();

    expect(moduleRef.get(CalendarEventsService)).toBeDefined();
    expect(moduleRef.get(CalendarEventsController)).toBeDefined();
    expect(moduleRef.get(CalendarEventAttachmentsController)).toBeDefined();
    expect(moduleRef.get(CalendarEventFileOwnerPolicy)).toBeDefined();
  });
});
