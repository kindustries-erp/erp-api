import { PATH_METADATA } from '@nestjs/common/constants';

import { RBAC_BRANCH_SCOPED_KEY } from '@/auth/decorators/branch-scoped.decorator';
import { RBAC_ANY_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { CashflowManagementAttachmentsController } from './cashflow-management-attachments.controller';

const proto =
  CashflowManagementAttachmentsController.prototype as unknown as Record<
    string,
    object
  >;

describe('CashflowManagementAttachmentsController', () => {
  it('route lồng dưới dòng tiền, có giới hạn chi nhánh theo chứng từ', () => {
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        CashflowManagementAttachmentsController,
      ),
    ).toBe('api/v2/cashflow-vouchers-management/:id/attachments');
    expect(
      Reflect.getMetadata(
        RBAC_BRANCH_SCOPED_KEY,
        CashflowManagementAttachmentsController,
      ),
    ).toEqual({ record: { table: 'cashflow_vouchers_management' } });
  });

  it.each([
    ['list', ErpAction.READ],
    ['downloadUrl', ErpAction.READ],
    ['content', ErpAction.READ],
    ['upload', ErpAction.UPDATE],
    ['remove', ErpAction.UPDATE],
  ])('%s cần %s của sao kê hoặc sổ quỹ; lệnh ghi có audit', (name, action) => {
    expect(Reflect.getMetadata(RBAC_ANY_PERMISSIONS_KEY, proto[name])).toEqual([
      { resource: ErpResource.BANK_STATEMENTS, action },
      { resource: ErpResource.CASH_STATEMENTS, action },
    ]);
    expect(!!Reflect.getMetadata(AUDIT_LOG_META_KEY, proto[name])).toBe(
      action === ErpAction.UPDATE,
    );
  });

  it('chuyển user và chi nhánh xuống facade', async () => {
    const facade = { upload: jest.fn(), remove: jest.fn() };
    const ctl = new CashflowManagementAttachmentsController(facade as never);
    const req = { user: { sub: 'u1' } };
    await ctl.upload('v1', [], { category: 'HOA_DON' }, req, 'b1');
    await ctl.remove('v1', 'a1', req, undefined);
    expect(facade.upload).toHaveBeenCalledWith(
      { userId: 'u1', branchId: 'b1' },
      'v1',
      [],
      'HOA_DON',
    );
    expect(facade.remove).toHaveBeenCalledWith(
      { userId: 'u1', branchId: undefined },
      'v1',
      'a1',
    );
  });
});
