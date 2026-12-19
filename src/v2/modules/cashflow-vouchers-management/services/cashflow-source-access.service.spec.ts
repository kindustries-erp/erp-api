import { ForbiddenException } from '@nestjs/common';

import { ErpResource, type RbacAccessService } from '@/v2/core/platform/rbac';
import { CashflowSourceAccessService } from './cashflow-source-access.service';

function setup(granted: ErpResource[]) {
  const rbac = {
    hasAllPermissions: jest.fn(
      (_u: string, perms: { resource: ErpResource }[]) =>
        Promise.resolve(perms.every((p) => granted.includes(p.resource))),
    ),
  } as unknown as RbacAccessService;
  return new CashflowSourceAccessService(rbac);
}

describe('CashflowSourceAccessService', () => {
  it('có cả hai quyền: không ép nguồn, giữ nguồn được xin', async () => {
    const svc = setup([
      ErpResource.BANK_STATEMENTS,
      ErpResource.CASH_STATEMENTS,
    ]);
    await expect(svc.resolveSourceType('u')).resolves.toBeUndefined();
    await expect(svc.resolveSourceType('u', 'CASH')).resolves.toBe('CASH');
  });

  it('chỉ có quyền sổ quỹ: ép CASH, xin BANK thì 403', async () => {
    const svc = setup([ErpResource.CASH_STATEMENTS]);
    await expect(svc.resolveSourceType('u')).resolves.toBe('CASH');
    await expect(svc.resolveSourceType('u', 'BANK')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('không có quyền nào thì 403; giá trị nguồn lạ bị bỏ qua', async () => {
    await expect(setup([]).resolveSourceType('u')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const svc = setup([ErpResource.BANK_STATEMENTS]);
    await expect(svc.resolveSourceType('u', 'X')).resolves.toBe('BANK');
  });

  it('assertSource chặn dòng thuộc nguồn không có quyền', async () => {
    const svc = setup([ErpResource.BANK_STATEMENTS]);
    await expect(svc.assertSource('u', 'BANK')).resolves.toBeUndefined();
    await expect(svc.assertSource('u', 'CASH')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
