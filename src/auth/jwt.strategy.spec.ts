import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { userStatusCache } from '@/v2/core/platform/users';
import type { UsersAuthService } from '@/v2/modules/users-management/services/users-auth.service';
import { JwtStrategy } from './jwt.strategy';

const config = {
  get: (_k: string, d: string) => d,
} as unknown as ConfigService;

const setup = (statuses: Record<string, string | null>) => {
  const findById = jest.fn((id: string) =>
    Promise.resolve(
      statuses[id] === undefined || statuses[id] === null
        ? null
        : { id, status: statuses[id] },
    ),
  );
  const strategy = new JwtStrategy(config, {
    findById,
  } as unknown as UsersAuthService);
  return { strategy, findById };
};

const payload = (sub: string, impersonatorId?: string) => ({
  sub,
  email: `${sub}@x.com`,
  status: 'ACTIVE',
  ...(impersonatorId ? { impersonatorId } : {}),
});

describe('JwtStrategy.validate', () => {
  beforeEach(() => userStatusCache.clear());

  it('tài khoản ACTIVE thì trả payload', async () => {
    const { strategy } = setup({ u1: 'ACTIVE' });
    await expect(strategy.validate(payload('u1'))).resolves.toMatchObject({
      sub: 'u1',
    });
  });

  it('tài khoản INACTIVE thì 401 dù token còn hạn', async () => {
    const { strategy } = setup({ u1: 'INACTIVE' });
    await expect(strategy.validate(payload('u1'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('tài khoản không còn (đã xóa) thì 401', async () => {
    const { strategy } = setup({});
    await expect(strategy.validate(payload('gone'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('người đang đóng vai bị vô hiệu hóa thì 401', async () => {
    const { strategy } = setup({ target: 'ACTIVE', admin: 'INACTIVE' });
    await expect(
      strategy.validate(payload('target', 'admin')),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('dùng cache: hai request liền nhau chỉ đọc DB một lần; invalidate thì đọc lại', async () => {
    const { strategy, findById } = setup({ u1: 'ACTIVE' });
    await strategy.validate(payload('u1'));
    await strategy.validate(payload('u1'));
    expect(findById).toHaveBeenCalledTimes(1);
    userStatusCache.invalidate('u1');
    await strategy.validate(payload('u1'));
    expect(findById).toHaveBeenCalledTimes(2);
  });
});
