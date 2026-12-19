import { GUARDS_METADATA } from '@nestjs/common/constants';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CalendarEventAttachmentsController } from './calendar-event-attachments.controller';
import { CalendarEventsController } from './calendar-events.controller';

describe('CalendarEvents Controllers RBAC & Guards', () => {
  it('CalendarEventsController gắn JwtAuthGuard ở controller và CoreRbacGuard cho POST/PATCH/DELETE', () => {
    const ctrlGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      CalendarEventsController,
    );
    expect(ctrlGuards).toContain(JwtAuthGuard);

    const listGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      CalendarEventsController.prototype.list,
    );
    expect(listGuards).toBeUndefined();

    const detailGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      CalendarEventsController.prototype.detail,
    );
    expect(detailGuards).toBeUndefined();

    const createPerms = Reflect.getMetadata(
      RBAC_PERMISSIONS_KEY,
      CalendarEventsController.prototype.create,
    );
    expect(createPerms).toEqual([
      { resource: ErpResource.CALENDAR_EVENTS, action: ErpAction.CREATE },
    ]);

    const updateGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      CalendarEventsController.prototype.update,
    );
    expect(updateGuards).toContain(CoreRbacGuard);
  });

  it('CalendarEventAttachmentsController cho phép GET bằng JwtAuthGuard và siết POST/DELETE bằng CALENDAR_EVENTS:UPDATE', () => {
    const ctrlGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      CalendarEventAttachmentsController,
    );
    expect(ctrlGuards).toContain(JwtAuthGuard);

    const uploadPerms = Reflect.getMetadata(
      RBAC_PERMISSIONS_KEY,
      CalendarEventAttachmentsController.prototype.upload,
    );
    expect(uploadPerms).toEqual([
      { resource: ErpResource.CALENDAR_EVENTS, action: ErpAction.UPDATE },
    ]);

    const removePerms = Reflect.getMetadata(
      RBAC_PERMISSIONS_KEY,
      CalendarEventAttachmentsController.prototype.remove,
    );
    expect(removePerms).toEqual([
      { resource: ErpResource.CALENDAR_EVENTS, action: ErpAction.UPDATE },
    ]);
  });
});
