import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { NotificationsPublisherService } from '@/v2/modules/notifications-inbox';
import { RbacPermission } from '@/v2/modules/rbac-roles/entities/rbac-permission.entity';
import { RbacUserRole } from '@/v2/modules/rbac-roles/entities/rbac-user-role.entity';

import type { SyncRangeResult } from './einvoice-gdt-sync.service';

/** Gom vấn đề của một lượt cron (phần lỗi, cửa sổ phải chia nhỏ, trùng số khác tiền, lỗi từng chiều). */
export function collectSyncProblems(
  sides: [string, SyncRangeResult | null][],
  errors: unknown[],
): string[] {
  const problems: string[] = [];
  for (const [label, stats] of sides) {
    const failed = stats?.failedSegments?.length ?? 0;
    const truncated = stats?.truncatedWindows ?? 0;
    const conflicts = stats?.identityConflicts?.length ?? 0;
    if (failed) problems.push(`${label}: ${failed} phần lỗi`);
    if (truncated) problems.push(`${label}: ${truncated} cửa sổ phải chia nhỏ`);
    if (conflicts)
      problems.push(`${label}: ${conflicts} hóa đơn cùng số nhưng khác tiền`);
  }
  for (const err of errors) {
    if (err)
      problems.push(
        `lỗi: ${err instanceof Error ? err.message : 'không xác định'}`,
      );
  }
  return problems;
}

/** Thông báo của cron đồng bộ hóa đơn, gửi người có quyền xem hóa đơn (resource `invoices` hoặc `*`). */
@Injectable()
export class EinvoiceSyncNotifier {
  private readonly logger = new Logger(EinvoiceSyncNotifier.name);

  constructor(
    private readonly notifications: NotificationsPublisherService,
    @InjectRepository(RbacPermission)
    private readonly permissionRepo: Repository<RbacPermission>,
    @InjectRepository(RbacUserRole)
    private readonly userRoleRepo: Repository<RbacUserRole>,
  ) {}

  async recipients(): Promise<string[]> {
    const perms = await this.permissionRepo.find({
      where: [{ resource: 'invoices' }, { resource: '*' }],
    });
    const roleIds = [...new Set(perms.map((p) => p.roleId))];
    if (roleIds.length === 0) return [];
    const userRoles = await this.userRoleRepo.find({
      where: { roleId: In(roleIds) },
    });
    return [...new Set(userRoles.map((ur) => ur.userId))];
  }

  private async send(
    type: 'ERROR' | 'WARNING' | 'INFO',
    title: string,
    message: string,
  ): Promise<void> {
    try {
      for (const userId of await this.recipients()) {
        await this.notifications.createForUser(userId, {
          type,
          title,
          message,
        });
      }
    } catch (err) {
      this.logger.error(
        `Không gửi được thông báo "${title}": ${(err as Error).message}`,
      );
    }
  }

  passwordError(details?: string) {
    return this.send(
      'ERROR',
      'Tạm dừng đồng bộ Cổng Thuế GDT (Sai mật khẩu)',
      `Hệ thống phát hiện thông tin đăng nhập Cổng Thuế GDT không chính xác (${details || 'Sai mật khẩu/tài khoản'}). Tiến trình tự động đồng bộ đã tạm dừng ngay lập tức để bảo vệ tài khoản tránh bị khóa. Vui lòng vào Cài đặt để cập nhật lại mật khẩu đúng.`,
    );
  }

  tokenExpired() {
    return this.send(
      'ERROR',
      'Token GDT hóa đơn hết hạn',
      'Vui lòng đăng nhập lại tại hoadondientu.gdt.gov.vn hoặc lưu lại mật khẩu trong hệ thống để tự động đồng bộ.',
    );
  }

  async incomplete(problems: string[]) {
    if (problems.length === 0) return;
    this.logger.warn(`Đồng bộ hóa đơn chưa đầy đủ: ${problems.join('; ')}`);
    await this.send(
      'WARNING',
      'Đồng bộ hóa đơn chưa đầy đủ',
      `Lượt đồng bộ Cổng Thuế có vấn đề: ${problems.join('; ')}. Các hóa đơn còn thiếu sẽ được quét lại ở lượt sau.`,
    );
  }

  async success(results: (SyncRangeResult | null)[]) {
    const imported = results.reduce((s, r) => s + (r?.imported ?? 0), 0);
    if (imported <= 0) return;
    const fetched = results.reduce(
      (s, r) => s + (r?.totalItemsFetched ?? 0),
      0,
    );
    await this.send(
      'INFO',
      'Đồng bộ hóa đơn thành công',
      `Hệ thống vừa đồng bộ và kiểm tra ${fetched} hóa đơn. Có ${imported} hóa đơn được thêm mới vào phần mềm. Sổ cái phụ tùng FIFO cũng đang được tự động tính toán lại.`,
    );
  }
}
