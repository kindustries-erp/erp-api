import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';

interface AuthenticatedUser {
  sub?: string;
  impersonatorId?: string;
}

/**
 * Guard bảo vệ dữ liệu nhóm CÁ NHÂN:
 * - Bắt buộc có danh tính người dùng (`req.user.sub`).
 * - Chặn tuyệt đối khi đang ở phiên "Đăng nhập hộ" (`impersonatorId`), kể cả Admin.
 */
@Injectable()
export class PersonalScopeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      user?: AuthenticatedUser;
    }>();
    const user = request?.user;

    if (!user?.sub) {
      throw new ForbiddenException('Không xác định được danh tính người dùng');
    }

    if (user.impersonatorId) {
      throw new ForbiddenException(
        'Không thể truy cập dữ liệu cá nhân khi đang đăng nhập hộ',
      );
    }

    return true;
  }
}
