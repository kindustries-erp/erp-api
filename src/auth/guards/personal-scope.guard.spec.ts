import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { PersonalScopeGuard } from './personal-scope.guard';

function makeContext(user?: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('PersonalScopeGuard', () => {
  const guard = new PersonalScopeGuard();

  it('cho phép user đã đăng nhập hợp lệ không có impersonatorId', () => {
    expect(guard.canActivate(makeContext({ sub: 'user-1' }))).toBe(true);
  });

  it('ném ForbiddenException khi thiếu req.user hoặc thiếu sub', () => {
    expect(() => guard.canActivate(makeContext(undefined))).toThrow(
      ForbiddenException,
    );
    expect(() => guard.canActivate(makeContext({}))).toThrow(
      ForbiddenException,
    );
  });

  it('ném ForbiddenException khi đang ở phiên đăng nhập hộ (impersonatorId)', () => {
    expect(() =>
      guard.canActivate(
        makeContext({ sub: 'user-1', impersonatorId: 'admin-1' }),
      ),
    ).toThrow(ForbiddenException);
  });
});
