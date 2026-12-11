import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/audit-core/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';
import { OperatingExpensesGarageService } from '../operating-expenses-garage.service';
import {
  OperatingExpensesGarageController,
  OpexRequest,
} from './operating-expenses-garage.controller';

const proto = OperatingExpensesGarageController.prototype as unknown as Record<
  string,
  object
>;
const handlers = Object.getOwnPropertyNames(proto).filter(
  (n) => n !== 'constructor',
);

describe('OperatingExpensesGarageController', () => {
  it('route gốc là api/v2/operating-expenses-garage', () => {
    expect(
      Reflect.getMetadata(PATH_METADATA, OperatingExpensesGarageController),
    ).toBe('api/v2/operating-expenses-garage');
  });

  it('GET column-options khai báo trước GET :id', () => {
    const gets = handlers.filter(
      (n) =>
        Reflect.getMetadata(METHOD_METADATA, proto[n]) === RequestMethod.GET,
    );
    const paths = gets.map((n) => Reflect.getMetadata(PATH_METADATA, proto[n]));
    expect(paths.indexOf('column-options')).toBeLessThan(paths.indexOf(':id'));
    const posts = handlers
      .filter(
        (n) =>
          Reflect.getMetadata(METHOD_METADATA, proto[n]) === RequestMethod.POST,
      )
      .map((n) => Reflect.getMetadata(PATH_METADATA, proto[n]));
    expect(posts.indexOf('sync')).toBeLessThan(
      posts.indexOf(':id/apply-recurring'),
    );
  });

  it('mọi handler có quyền GARAGE đúng hành động; lệnh ghi có audit', () => {
    const expected: Record<string, ErpAction> = {
      findAll: ErpAction.READ,
      columnOptions: ErpAction.READ,
      findOne: ErpAction.READ,
      create: ErpAction.CREATE,
      applyRecurring: ErpAction.UPDATE,
      update: ErpAction.UPDATE,
      remove: ErpAction.DELETE,
      sync: ErpAction.UPDATE,
    };
    for (const name of handlers) {
      const perms = Reflect.getMetadata(
        RBAC_PERMISSIONS_KEY,
        proto[name],
      ) as Array<{
        resource: string;
        action: string;
      }>;
      expect(perms).toEqual([
        { resource: ErpResource.GARAGE, action: expected[name] },
      ]);
      const audited = Reflect.getMetadata(AUDIT_LOG_META_KEY, proto[name]);
      expect(Boolean(audited)).toBe(expected[name] !== ErpAction.READ);
    }
  });

  it('sửa/xóa: đặt beforeSnapshot rồi gọi facade với người thao tác', async () => {
    const service = {
      snapshot: jest.fn().mockResolvedValue({ id: 'o-1', amount: '1.00' }),
      update: jest.fn().mockResolvedValue({}),
      remove: jest.fn().mockResolvedValue({}),
    };
    const controller = new OperatingExpensesGarageController(
      service as unknown as OperatingExpensesGarageService,
    );
    const req: OpexRequest = { user: { sub: 'u-1' } };
    await controller.update('o-1', { note: 'x' }, req);
    expect(req.beforeSnapshot).toEqual({ id: 'o-1', amount: '1.00' });
    expect(service.update).toHaveBeenCalledWith('o-1', { note: 'x' }, 'u-1');
    await controller.remove('o-1', {});
    expect(service.remove).toHaveBeenCalledWith('o-1', undefined);
  });
});
