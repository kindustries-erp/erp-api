import { CanActivate, Injectable } from '@nestjs/common';
import { assertKgaraApiEnabled } from './kgara-availability.helper';

/** Chặn các route đồng bộ khi KGara đã ngừng: trả 410 trước khi chạm DB hay gọi ra ngoài. */
@Injectable()
export class KgaraApiEnabledGuard implements CanActivate {
  canActivate(): boolean {
    assertKgaraApiEnabled();
    return true;
  }
}
