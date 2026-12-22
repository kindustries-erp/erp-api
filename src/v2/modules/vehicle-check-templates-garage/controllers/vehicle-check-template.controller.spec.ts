import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { VehicleCheckTemplatesGarageService } from '../vehicle-check-templates-garage.service';
import { VehicleCheckTemplateController } from './vehicle-check-template.controller';

const proto = VehicleCheckTemplateController.prototype as unknown as Record<
  string,
  object
>;
const handlers = Object.getOwnPropertyNames(proto).filter(
  (n) => n !== 'constructor',
);

describe('VehicleCheckTemplateController', () => {
  it('route gốc là api/v2/vehicle-check-templates-garage', () => {
    expect(
      Reflect.getMetadata(PATH_METADATA, VehicleCheckTemplateController),
    ).toBe('api/v2/vehicle-check-templates-garage');
  });

  it('PATCH reorder khai báo trước PATCH :id', () => {
    const patches = handlers
      .filter(
        (n) =>
          Reflect.getMetadata(METHOD_METADATA, proto[n]) ===
          RequestMethod.PATCH,
      )
      .map((n) => Reflect.getMetadata(PATH_METADATA, proto[n]));
    expect(patches.indexOf('reorder')).toBeLessThan(patches.indexOf(':id'));
  });

  it('đọc cần READ, mọi lệnh ghi cần UPDATE của resource Setting và có audit', () => {
    for (const name of handlers) {
      const perms = Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name]);
      const action = name === 'findTree' ? ErpAction.READ : ErpAction.UPDATE;
      expect(perms).toEqual([
        { resource: ErpResource.GARAGE_VEHICLE_CHECK_TEMPLATES, action },
      ]);
      const audited = Reflect.getMetadata(AUDIT_LOG_META_KEY, proto[name]);
      if (name === 'findTree') expect(audited).toBeUndefined();
      else expect(audited).toBeDefined();
    }
  });

  it('truyền actor từ JWT xuống service', async () => {
    const service = {
      create: jest.fn().mockResolvedValue({}),
    } as unknown as VehicleCheckTemplatesGarageService;
    const controller = new VehicleCheckTemplateController(service);
    const dto = { kind: 'SECTION', code: 'X', name: 'X' } as never;
    await controller.create(dto, { user: { sub: 'user-1' } });
    expect(service.create).toHaveBeenCalledWith(dto, 'user-1');
  });
});
