import { NotFoundException } from '@nestjs/common';
import { CalendarEventsService } from './calendar-events.service';
import { CalendarEvent } from './entities/calendar-event.entity';
import { CalendarEventColor } from './enums/calendar-event-color.enum';
import { CalendarEventsCommandService } from './services/calendar-events-command.service';
import { CalendarEventsQueryService } from './services/calendar-events-query.service';

describe('CalendarEventsService', () => {
  const makeEvent = (overrides: Partial<CalendarEvent> = {}): CalendarEvent =>
    ({
      id: 'evt-1',
      createdBy: 'user-1',
      createdByName: 'Nguyễn Văn A',
      title: 'Họp giao ban tuần',
      description: 'Phòng họp A1',
      startAt: new Date('2026-12-02T09:00:00.000Z'),
      endAt: new Date('2026-12-02T10:00:00.000Z'),
      isAllDay: false,
      colorToken: CalendarEventColor.TEAL,
      isCompleted: false,
      isDeleted: false,
      extraData: {},
      createdAt: new Date('2026-12-01T08:00:00.000Z'),
      updatedAt: new Date('2026-12-01T08:00:00.000Z'),
      ...overrides,
    }) as CalendarEvent;

  it('list() trả về danh sách DTO kèm attachmentCount', async () => {
    const queryService = {
      list: jest
        .fn()
        .mockResolvedValue([{ event: makeEvent(), attachmentCount: 2 }]),
    } as unknown as CalendarEventsQueryService;
    const commandService = {} as CalendarEventsCommandService;
    const service = new CalendarEventsService(queryService, commandService);

    const result = await service.list({
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-31T23:59:59.999Z',
    });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'evt-1',
      title: 'Họp giao ban tuần',
      attachmentCount: 2,
      colorToken: CalendarEventColor.TEAL,
    });
  });

  it('create() ủy quyền cho commandService và trả DTO với attachmentCount = 0', async () => {
    const created = makeEvent({ id: 'evt-2' });
    const commandService = {
      create: jest.fn().mockResolvedValue(created),
    } as unknown as CalendarEventsCommandService;
    const queryService = {} as CalendarEventsQueryService;
    const service = new CalendarEventsService(queryService, commandService);

    const out = await service.create(
      { userId: 'user-1', userName: 'Nguyễn Văn A' },
      {
        title: 'Họp giao ban tuần',
        startAt: '2026-12-02T09:00:00.000Z',
      },
    );

    expect(out.id).toBe('evt-2');
    expect(out.attachmentCount).toBe(0);
  });

  it('update() ném NotFoundException nếu không tìm thấy sự kiện', async () => {
    const commandService = {
      update: jest
        .fn()
        .mockRejectedValue(new NotFoundException('Không tìm thấy')),
    } as unknown as CalendarEventsCommandService;
    const queryService = {} as CalendarEventsQueryService;
    const service = new CalendarEventsService(queryService, commandService);

    await expect(
      service.update('missing-id', { title: 'Mới' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('remove() gọi softDelete kèm actorUserId', async () => {
    const commandService = {
      softDelete: jest.fn().mockResolvedValue({ id: 'evt-1' }),
    } as unknown as CalendarEventsCommandService;
    const queryService = {} as CalendarEventsQueryService;
    const service = new CalendarEventsService(queryService, commandService);

    const res = await service.remove('evt-1', 'user-1');
    expect(commandService.softDelete).toHaveBeenCalledWith('evt-1', 'user-1');
    expect(res).toEqual({ id: 'evt-1' });
  });
});
