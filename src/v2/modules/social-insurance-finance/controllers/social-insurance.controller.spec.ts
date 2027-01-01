import { RBAC_BRANCH_SCOPED_KEY } from '@/auth/decorators/branch-scoped.decorator';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { AUDIT_LOG_META_KEY } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { SocialInsuranceController } from './social-insurance.controller';

const handler = (method: string) =>
  (SocialInsuranceController.prototype as unknown as Record<string, object>)[
    method
  ];

describe('SocialInsuranceController', () => {
  it('lọc theo chi nhánh', () => {
    expect(
      Reflect.getMetadata(RBAC_BRANCH_SCOPED_KEY, SocialInsuranceController),
    ).toEqual({ queryParam: 'branchId' });
  });

  it.each([
    ['overview', 'read'],
    ['sheet', 'read'],
    ['export', 'read'],
    ['template', 'read'],
    ['import', 'update'],
    ['remove', 'update'],
    ['note', 'update'],
    ['code', 'update'],
  ])('%s cần quyền social_insurance:%s', (method, action) => {
    expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, handler(method))).toEqual([
      { resource: 'social_insurance', action },
    ]);
  });

  it('không ghi mã số BHXH vào nhật ký', () => {
    const { bodyKeys } = Reflect.getMetadata(
      AUDIT_LOG_META_KEY,
      handler('code'),
    ) as { bodyKeys: string[] };
    expect(bodyKeys).not.toContain('code');
  });
});
