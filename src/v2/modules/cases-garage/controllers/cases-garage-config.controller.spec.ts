import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CasesGarageModule } from '../cases-garage.module';
import { CasesGarageConfigController } from './cases-garage-config.controller';
import { CasesGarageController } from './cases-garage.controller';

describe('CasesGarageConfigController', () => {
  it('yêu cầu GARAGE:READ và chuyển xuống service', async () => {
    expect(
      Reflect.getMetadata(
        RBAC_PERMISSIONS_KEY,
        CasesGarageConfigController.prototype.configOptions,
      ),
    ).toEqual([{ resource: ErpResource.GARAGE, action: ErpAction.READ }]);
    const service = { configOptions: jest.fn() };
    await new CasesGarageConfigController(service as never).configOptions();
    expect(service.configOptions).toHaveBeenCalled();
  });

  it('đăng ký trước controller có `GET :id`', () => {
    const list = Reflect.getMetadata(
      'controllers',
      CasesGarageModule,
    ) as unknown[];
    const at = list.indexOf(CasesGarageConfigController);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(list.indexOf(CasesGarageController));
  });
});
