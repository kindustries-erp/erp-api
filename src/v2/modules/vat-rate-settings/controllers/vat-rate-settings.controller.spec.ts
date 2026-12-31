import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { RbacAccessService } from '@/v2/core/platform/rbac';
import { VatRateSettingsService } from '../vat-rate-settings.service';
import { VatRateSettingsController } from './vat-rate-settings.controller';

describe('VatRateSettingsController', () => {
  it('khởi tạo được, đọc không cần quyền riêng, ghi cần quyền Hồ sơ công ty', async () => {
    const mod = await Test.createTestingModule({
      controllers: [VatRateSettingsController],
      providers: [
        VatRateSettingsService,
        { provide: getDataSourceToken(), useValue: {} },
        { provide: RbacAccessService, useValue: { hasPermission: jest.fn() } },
      ],
    }).compile();
    const c = mod.get(VatRateSettingsController);
    const permOf = (fn: unknown) =>
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, fn as object) as unknown;
    expect(permOf(c.list)).toBeUndefined();
    for (const fn of [c.create, c.update, c.remove])
      expect(JSON.stringify(permOf(fn))).toContain('company_profile');
  });
});
