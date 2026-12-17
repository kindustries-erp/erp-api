import 'reflect-metadata';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AccountingCoreController } from './accounting-core.controller';

describe('AccountingCoreController', () => {
  it('bắt buộc đăng nhập cho toàn bộ route V1', () => {
    const guards = Reflect.getMetadata(
      '__guards__',
      AccountingCoreController,
    ) as unknown[];
    expect(guards).toContain(JwtAuthGuard);
  });
});
