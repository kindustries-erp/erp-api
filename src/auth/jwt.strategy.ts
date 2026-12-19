import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { USER_STATUS_ACTIVE, userStatusCache } from '@/v2/core/platform/users';
import { UsersAuthService } from '@/v2/modules/users-management/services/users-auth.service';

export interface JwtPayload {
  sub: string;
  email: string;
  status: string;
  impersonatorId?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly users: UsersAuthService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        ExtractJwt.fromUrlQueryParameter('access_token'),
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>(
        'JWT_SECRET',
        'erp-core-dev-secret',
      ),
    });
  }

  /**
   * Token còn hạn chưa đủ: tài khoản (và người đang đóng vai, nếu có) phải còn ACTIVE.
   * Tài khoản bị vô hiệu hóa, xóa, hoặc khóa do nhân viên nghỉ việc thì bị chặn ngay ở request kế tiếp.
   */
  async validate(payload: JwtPayload): Promise<JwtPayload> {
    await this.assertActive(payload.sub);
    if (payload.impersonatorId) await this.assertActive(payload.impersonatorId);
    return payload;
  }

  private async assertActive(userId: string): Promise<void> {
    let status = userStatusCache.get(userId);
    if (status === undefined) {
      status = (await this.users.findById(userId))?.status ?? null;
      userStatusCache.set(userId, status);
    }
    if (status !== USER_STATUS_ACTIVE) {
      throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa');
    }
  }
}
