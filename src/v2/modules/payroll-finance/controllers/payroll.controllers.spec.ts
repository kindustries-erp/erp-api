import { RBAC_BRANCH_SCOPED_KEY } from '@/auth/decorators/branch-scoped.decorator';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { actorOf } from './controller.helpers';
import { PayrollItemsController } from './payroll-items.controller';
import { PayrollProfilesController } from './payroll-profiles.controller';
import { PayrollRunsController } from './payroll-runs.controller';
import { PayrollSettingsController } from './payroll-settings.controller';

type Proto = Record<string, object>;
const handler = (controller: { prototype: object }, method: string) =>
  (controller.prototype as Proto)[method];

describe('controller tính lương', () => {
  it.each([
    [PayrollRunsController, 'payroll_runs_finance'],
    [PayrollProfilesController, 'payroll_profiles_finance'],
    [PayrollItemsController, undefined],
  ])('%p lọc theo chi nhánh', (controller, table) => {
    expect(Reflect.getMetadata(RBAC_BRANCH_SCOPED_KEY, controller)).toEqual({
      ...(table && { record: { table } }),
      queryParam: 'branchId',
    });
  });

  it.each([
    [PayrollRunsController, 'overview', 'read'],
    [PayrollRunsController, 'sheet', 'read'],
    [PayrollRunsController, 'export', 'read'],
    [PayrollRunsController, 'lock', 'approve'],
    [PayrollRunsController, 'reopen', 'approve'],
    [PayrollProfilesController, 'list', 'read'],
    [PayrollProfilesController, 'history', 'read'],
    [PayrollProfilesController, 'template', 'read'],
    [PayrollProfilesController, 'save', 'update'],
    [PayrollProfilesController, 'remove', 'update'],
    [PayrollProfilesController, 'import', 'update'],
    [PayrollItemsController, 'template', 'read'],
    [PayrollItemsController, 'save', 'update'],
    [PayrollItemsController, 'import', 'update'],
    [PayrollSettingsController, 'list', 'read'],
    [PayrollSettingsController, 'save', 'update'],
    [PayrollSettingsController, 'approve', 'approve'],
  ])('%p.%s cần quyền payroll:%s', (controller, method, action) => {
    expect(
      Reflect.getMetadata(RBAC_PERMISSIONS_KEY, handler(controller, method)),
    ).toEqual([{ resource: 'payroll', action }]);
  });

  it('tài khoản giới hạn chi nhánh chỉ xem được mức pháp định', () => {
    const scoped = (method: string) =>
      Reflect.hasMetadata(
        RBAC_BRANCH_SCOPED_KEY,
        handler(PayrollSettingsController, method),
      );
    expect(scoped('list')).toBe(true);
    expect(scoped('save')).toBe(false);
    expect(scoped('approve')).toBe(false);
  });

  it.each([
    [PayrollProfilesController, 'save'],
    [PayrollItemsController, 'save'],
  ])('%p.%s không ghi số tiền vào nhật ký', (controller, method) => {
    const { bodyKeys } = Reflect.getMetadata(
      AUDIT_LOG_META_KEY,
      handler(controller, method),
    ) as { bodyKeys: string[] };
    expect(bodyKeys).toContain('employeeId');
    for (const key of ['baseSalary', 'items', 'allowances', 'note']) {
      expect(bodyKeys).not.toContain(key);
    }
  });

  it('lấy chi nhánh được phân quyền từ guard', () => {
    expect(actorOf({ user: { sub: 'u' } }).allowedBranchIds).toBeNull();
    expect(
      actorOf({ rbacBranchScope: { restricted: true, branchIds: ['dt'] } })
        .allowedBranchIds,
    ).toEqual(['dt']);
  });
});
