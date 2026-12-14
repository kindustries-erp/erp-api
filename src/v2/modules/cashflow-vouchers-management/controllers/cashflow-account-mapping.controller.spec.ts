import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpResource } from '@/v2/core/rbac-core';
import { CashflowAccountMappingController } from './cashflow-account-mapping.controller';

describe('CashflowAccountMappingController', () => {
  const query = { findAll: jest.fn() };
  const command = { create: jest.fn(), update: jest.fn(), remove: jest.fn() };
  const controller = new CashflowAccountMappingController(
    query as never,
    command as never,
  );

  it('chuyển lệnh xuống service', () => {
    void controller.findAll({});
    void controller.create({ direction: 'IN', classificationCode: 'X' });
    void controller.update('rule-1', { note: 'n' });
    void controller.remove('rule-1');
    expect(query.findAll).toHaveBeenCalledWith({});
    expect(command.create).toHaveBeenCalled();
    expect(command.update).toHaveBeenCalledWith('rule-1', { note: 'n' });
    expect(command.remove).toHaveBeenCalledWith('rule-1');
  });

  it('lệnh ghi đòi quyền cấu hình kế toán', () => {
    for (const method of ['create', 'update', 'remove'] as const) {
      const required = Reflect.getMetadata(
        RBAC_PERMISSIONS_KEY,
        CashflowAccountMappingController.prototype[method],
      ) as { resource: ErpResource }[];
      expect(required.map((p) => p.resource)).toEqual([
        ErpResource.ACCOUNTING_CONFIGS,
      ]);
    }
  });
});
