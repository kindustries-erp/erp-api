import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import type { ExecutionContext } from '@nestjs/common';

import {
  BranchScopeRestricted,
  RBAC_BRANCH_SCOPE_REQUEST_KEY,
  StrictBranchId,
} from './branch-scoped.decorator';

/** Lấy hàm factory của param decorator để gọi trực tiếp với request giả. */
function factoryOf(decorator: () => ParameterDecorator) {
  class Probe {
    handler(@decorator() _value: unknown) {
      return _value;
    }
  }
  const meta = Reflect.getMetadata(ROUTE_ARGS_METADATA, Probe, 'handler') as
    | Record<
        string,
        { factory: (data: unknown, ctx: ExecutionContext) => unknown }
      >
    | undefined;
  const { factory } = Object.values(meta ?? {})[0];
  return (request: Record<string, unknown>) =>
    factory(undefined, {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext);
}

const restricted = {
  [RBAC_BRANCH_SCOPE_REQUEST_KEY]: { restricted: true, branchIds: ['b-dt'] },
};

describe('param decorator phạm vi chi nhánh', () => {
  const strictBranchId = factoryOf(StrictBranchId);
  const scopeRestricted = factoryOf(BranchScopeRestricted);

  it('StrictBranchId: trả chi nhánh khi quyền bị giới hạn hoặc web gửi cờ lọc chặt', () => {
    expect(
      strictBranchId({ ...restricted, headers: { 'x-erp-branch-id': 'b-dt' } }),
    ).toBe('b-dt');
    expect(
      strictBranchId({
        headers: { 'x-erp-branch-id': ' b-pq ', 'x-erp-branch-strict': '1' },
      }),
    ).toBe('b-pq');
  });

  it('StrictBranchId: xem toàn công ty thì undefined dù shell có gửi chi nhánh', () => {
    expect(
      strictBranchId({ headers: { 'x-erp-branch-id': 'b-dt' } }),
    ).toBeUndefined();
    expect(
      strictBranchId({
        headers: { 'x-erp-branch-id': 'b-dt', 'x-erp-branch-strict': '0' },
      }),
    ).toBeUndefined();
    expect(
      strictBranchId({ headers: { 'x-erp-branch-strict': '1' } }),
    ).toBeUndefined();
  });

  it('BranchScopeRestricted: đúng khi quyền bị giới hạn hoặc cờ lọc chặt bằng 1', () => {
    expect(scopeRestricted({ ...restricted, headers: {} })).toBe(true);
    expect(scopeRestricted({ headers: { 'x-erp-branch-strict': '1' } })).toBe(
      true,
    );
    expect(scopeRestricted({ headers: { 'x-erp-branch-strict': '0' } })).toBe(
      false,
    );
    expect(scopeRestricted({ headers: {} })).toBe(false);
  });
});
