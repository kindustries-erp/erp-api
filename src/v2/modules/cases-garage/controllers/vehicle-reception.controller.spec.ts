import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { ReceptionStage } from '../entities/vehicle-reception.enums';
import { VehicleReceptionsGarageService } from '../vehicle-receptions-garage.service';
import { VehicleReceptionController } from './vehicle-reception.controller';

const proto = VehicleReceptionController.prototype as unknown as Record<
  string,
  object
>;
const handlers = Object.getOwnPropertyNames(proto).filter(
  (n) => n !== 'constructor',
);

const EXPECTED: Record<string, ErpAction> = {
  findAll: ErpAction.READ,
  columnOptions: ErpAction.READ,
  findOne: ErpAction.READ,
  create: ErpAction.CREATE,
  update: ErpAction.UPDATE,
  saveChecks: ErpAction.UPDATE,
  receive: ErpAction.UPDATE,
  deliver: ErpAction.UPDATE,
  cancel: ErpAction.UPDATE,
  caseDraft: ErpAction.READ,
  createCase: ErpAction.UPDATE,
  remove: ErpAction.DELETE,
};

/** Quyền thêm ngoài resource phiếu (AND): tạo RO cần quyền tạo vụ việc garage. */
const EXTRA: Record<
  string,
  Array<{ resource: ErpResource; action: ErpAction }>
> = {
  caseDraft: [{ resource: ErpResource.GARAGE, action: ErpAction.CREATE }],
  createCase: [{ resource: ErpResource.GARAGE, action: ErpAction.CREATE }],
};

describe('VehicleReceptionController', () => {
  it('route gốc là api/v2/cases-garage/receptions', () => {
    expect(Reflect.getMetadata(PATH_METADATA, VehicleReceptionController)).toBe(
      'api/v2/cases-garage/receptions',
    );
  });

  it('GET column-options khai báo trước GET :id', () => {
    const gets = handlers
      .filter(
        (n) =>
          Reflect.getMetadata(METHOD_METADATA, proto[n]) === RequestMethod.GET,
      )
      .map((n) => Reflect.getMetadata(PATH_METADATA, proto[n]));
    expect(gets.indexOf('column-options')).toBeLessThan(gets.indexOf(':id'));
  });

  it('mỗi handler có quyền đúng trên resource phiếu; lệnh ghi có audit, lệnh đọc không', () => {
    expect(handlers.sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const name of handlers) {
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name])).toEqual([
        {
          resource: ErpResource.GARAGE_VEHICLE_RECEPTIONS,
          action: EXPECTED[name],
        },
        ...(EXTRA[name] ?? []),
      ]);
      const audited = Reflect.getMetadata(AUDIT_LOG_META_KEY, proto[name]);
      if (EXPECTED[name] === ErpAction.READ) expect(audited).toBeUndefined();
      else expect(audited).toBeDefined();
    }
  });

  it('update và remove chụp beforeSnapshot cho audit, truyền actor', async () => {
    const service = {
      snapshot: jest.fn().mockResolvedValue({ id: 'r1' }),
      update: jest.fn().mockResolvedValue({}),
      remove: jest.fn().mockResolvedValue({}),
    } as unknown as VehicleReceptionsGarageService;
    const controller = new VehicleReceptionController(service);

    const req: { user: { sub: string }; beforeSnapshot?: unknown } = {
      user: { sub: 'user-1' },
    };
    await controller.update('r1', { odometerKm: 1 }, req);
    expect(req.beforeSnapshot).toEqual({ id: 'r1' });
    expect(service.update).toHaveBeenCalledWith(
      'r1',
      { odometerKm: 1 },
      'user-1',
    );

    await controller.remove('r1', req);
    expect(service.remove).toHaveBeenCalledWith('r1', 'user-1');
  });

  it('columnOptions chặn pageSize trong 1..200', async () => {
    const service = {
      findColumnOptions: jest.fn().mockResolvedValue({}),
    } as unknown as VehicleReceptionsGarageService;
    await new VehicleReceptionController(service).columnOptions(
      'status',
      undefined,
      '0',
      '9999',
    );
    expect(service.findColumnOptions).toHaveBeenCalledWith(
      'status',
      undefined,
      1,
      200,
      undefined,
    );
  });

  it('saveChecks truyền stage xuống service', async () => {
    const service = {
      saveChecks: jest.fn().mockResolvedValue({}),
    } as unknown as VehicleReceptionsGarageService;
    const dto = { items: [] };
    await new VehicleReceptionController(service).saveChecks(
      'r1',
      ReceptionStage.DELIVERY,
      dto,
      {},
    );
    expect(service.saveChecks).toHaveBeenCalledWith(
      'r1',
      ReceptionStage.DELIVERY,
      dto,
      undefined,
    );
  });

  it('POST :id/create-case truyền body form, chi nhánh và actor cho service', async () => {
    expect(Reflect.getMetadata(PATH_METADATA, proto.createCase)).toBe(
      ':id/create-case',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, proto.createCase)).toBe(
      RequestMethod.POST,
    );
    const service = {
      createCase: jest.fn().mockResolvedValue({ data: {} }),
    } as unknown as VehicleReceptionsGarageService;
    const controller = new VehicleReceptionController(service);

    const body = { licensePlate: '51A-1', customerPhone: '84912345678' };
    await controller.createCase('r1', body, 'b1', { user: { sub: 'user-1' } });
    expect(service.createCase).toHaveBeenCalledWith('r1', 'b1', body, 'user-1');
  });
});
