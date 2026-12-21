import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CasesGarageModule } from '../cases-garage.module';
import { CasesGarageController } from './cases-garage.controller';
import { CasesGarageSyncController } from './cases-garage-sync.controller';

const proto = CasesGarageSyncController.prototype;
const meta = (key: string, handler: object): unknown =>
  Reflect.getMetadata(key, handler);

describe('CasesGarageSyncController', () => {
  it.each([
    ['start', RequestMethod.POST, 'sync', ErpAction.CREATE],
    ['status', RequestMethod.GET, 'sync/status', ErpAction.READ],
    ['syncCase', RequestMethod.POST, ':id/sync', ErpAction.CREATE],
  ] as const)('%s: route và quyền', (name, method, path, action) => {
    expect(meta(METHOD_METADATA, proto[name])).toBe(method);
    expect(meta(PATH_METADATA, proto[name])).toBe(path);
    expect(meta(RBAC_PERMISSIONS_KEY, proto[name])).toEqual([
      { resource: ErpResource.GARAGE, action },
    ]);
  });

  it('hai lệnh đồng bộ ghi audit có entityType', () => {
    for (const handler of [proto.start, proto.syncCase]) {
      expect(meta(AUDIT_LOG_META_KEY, handler)).toEqual({
        module: 'cases-garage',
        actionType: 'SYNC_KGARA',
        entityType: 'GARAGE_CASE',
      });
    }
  });

  it('chuyển xuống service', async () => {
    const service = {
      start: jest.fn(),
      status: jest.fn(),
      syncCase: jest.fn(),
    };
    const controller = new CasesGarageSyncController(service as never);
    controller.start({ scope: 'cases' });
    controller.status();
    await controller.syncCase('id1', 'B1');
    expect(service.start).toHaveBeenCalledWith({ scope: 'cases' });
    expect(service.status).toHaveBeenCalled();
    expect(service.syncCase).toHaveBeenCalledWith('B1', 'id1');
  });

  it('đăng ký trước controller có `GET :id`', () => {
    const list = meta('controllers', CasesGarageModule) as unknown[];
    const at = list.indexOf(CasesGarageSyncController);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(list.indexOf(CasesGarageController));
  });
});
