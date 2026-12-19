import 'reflect-metadata';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { BadRequestException, RequestMethod } from '@nestjs/common';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { splitCaseUpdate } from '../helpers/case-update.split';
import { CasesGarageCommandsController } from './cases-garage-commands.controller';

const proto = CasesGarageCommandsController.prototype as unknown as Record<
  string,
  () => void
>;
const route = (name: string) => ({
  path: Reflect.getMetadata(PATH_METADATA, proto[name]),
  method: Reflect.getMetadata(METHOD_METADATA, proto[name]),
});
const perms = (name: string) =>
  Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name]);

describe('CasesGarageCommandsController', () => {
  it('route tĩnh next-code có mặt và là GET', () => {
    expect(route('nextCode')).toEqual({
      path: 'next-code',
      method: RequestMethod.GET,
    });
  });

  it('RBAC dùng enum GARAGE với CREATE/UPDATE/DELETE đúng lệnh', () => {
    const toJson = (n: string) => JSON.stringify(perms(n));
    expect(toJson('create')).toContain(ErpAction.CREATE);
    expect(toJson('remove')).toContain(ErpAction.DELETE);
    expect(toJson('update')).toContain(ErpAction.UPDATE);
    expect(toJson('create')).toContain(ErpResource.GARAGE);
  });

  it('PATCH :id/config cần quyền GARAGE UPDATE', () => {
    expect(route('updateConfig')).toEqual({
      path: ':id/config',
      method: RequestMethod.PATCH,
    });
    const json = JSON.stringify(perms('updateConfig'));
    expect(json).toContain(ErpAction.UPDATE);
    expect(json).toContain(ErpResource.GARAGE);
  });

  it('hai route sửa vụ việc đều ghi audit theo đối tượng GARAGE_CASE', () => {
    const meta = (n: string) =>
      Reflect.getMetadata(AUDIT_LOG_META_KEY, proto[n]);
    const target = { module: 'cases-garage', entityType: 'GARAGE_CASE' };
    expect(meta('update')).toEqual(target);
    expect(meta('updateConfig')).toEqual({
      ...target,
      actionType: 'UPDATE_CONFIG',
    });
  });

  it('cấu hình: chuyển chi nhánh xuống facade và gắn ảnh chụp audit vào request', () => {
    const change = { before: { a: 1 }, after: { a: 2 } };
    const service = {
      updateConfig: jest.fn((_b, _i, _d, audit) => audit(change)),
      update: jest.fn((_b, _i, _d, audit) => audit(change)),
    };
    const c = new CasesGarageCommandsController(service as never);
    const req: Record<string, unknown> = {};
    c.updateConfig('id', {}, 'B1', req);
    expect(service.updateConfig).toHaveBeenCalledWith(
      'B1',
      'id',
      {},
      expect.any(Function),
    );
    expect(req).toEqual({ beforeSnapshot: { a: 1 }, afterSnapshot: { a: 2 } });
    const plain: Record<string, unknown> = {};
    c.update('id', {}, undefined, plain);
    expect(plain).toEqual({ beforeSnapshot: { a: 1 } });
  });

  it('không gửi chi nhánh → facade nhận undefined (mọi chi nhánh); có thì chuyển xuống', () => {
    const service = { create: jest.fn(), remove: jest.fn() };
    const c = new CasesGarageCommandsController(service as never);
    c.create({} as never, undefined, { user: { sub: 'u' } });
    expect(service.create).toHaveBeenCalledWith(undefined, {}, 'u');
    c.remove('id', 'B1');
    expect(service.remove).toHaveBeenCalledWith('B1', 'id');
  });
});

describe('CasesGarageCommandsController: đầu phiếu báo giá (quote)', () => {
  it('tạo và sửa chuyển nguyên quote xuống facade', () => {
    const service = { create: jest.fn(), update: jest.fn() };
    const c = new CasesGarageCommandsController(service as never);
    const create = {
      licensePlate: '30A-1',
      quote: { isInsuranceVehicle: true, insurerReceivableAmount: 100 },
    };
    c.create(create as never, 'B1', { user: { sub: 'u1' } });
    expect(service.create).toHaveBeenCalledWith('B1', create, 'u1');
    const patch = { quote: { discountRate: 10 } };
    c.update('id', patch as never, 'B1', {});
    expect(service.update).toHaveBeenCalledWith(
      'B1',
      'id',
      patch,
      expect.any(Function),
    );
  });

  it('quote (kể cả null) đi luồng sửa header, không lẫn vào cấu hình ERP', () => {
    expect(splitCaseUpdate({ quote: { driverName: 'A' } } as never)).toEqual({
      config: null,
      rest: { quote: { driverName: 'A' } },
    });
    expect(splitCaseUpdate({ quote: null } as never)).toEqual({
      config: null,
      rest: { quote: null },
    });
  });
});
