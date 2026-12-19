import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import type { NotificationPayload } from '@/v2/core/platform/notifications';
import { isAdminEmail } from '@/v2/core/platform/users/helpers/admin-email.helper';
import { NotificationsPublisherService } from '@/v2/modules/notifications-inbox/services/notifications-publisher.service';
import type { ZaloAlertKind } from '@/v2/modules/zalo-oa';

export type CareAlertKind = ZaloAlertKind | 'UNCERTAIN' | 'WITHDRAW_NO_PHONE';

/** Cùng một loại cảnh báo chỉ gửi lại sau 6 giờ (tránh spam admin mỗi 10 phút). */
export const CARE_ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export const CUSTOMER_CARE_ALERT_TARGET = 'CUSTOMER_CARE_GARAGE';

const ALERT_TEXT: Record<CareAlertKind, { title: string; message: string }> = {
  TOKEN: {
    title: 'Zalo: token hết hiệu lực, đã dừng gửi tin',
    message:
      'Vào Zalo API Explorer → chọn OA Access Token → lấy cặp token mới → sửa ZALO_ACCESS_TOKEN, ZALO_REFRESH_TOKEN trong env (secret <TENANT>_<STAGE>_API_ENV) → deploy lại. Tin chờ gửi được giữ lại.',
  },
  BALANCE: {
    title: 'Zalo: tài khoản ZBS hết số dư',
    message:
      'Đã dừng gửi tin chăm sóc khách. Nạp tiền tại account.zalo.solutions; tin chờ gửi được giữ lại.',
  },
  OA_BLOCKED: {
    title: 'Zalo: OA bị chặn gửi tin qua SĐT',
    message:
      'Zalo chặn OA do phát hiện vi phạm (-1351). Đã dừng mọi chiến dịch, cần liên hệ Zalo.',
  },
  CONFIG: {
    title: 'Zalo: lỗi cấu hình hoặc quyền của OA/ứng dụng',
    message:
      'Đã dừng gửi tin chăm sóc khách. Kiểm tra gói OA, quyền gửi tin qua SĐT và liên kết ZBS Account.',
  },
  TEMPLATE: {
    title: 'Zalo: template chưa duyệt hoặc tham số sai',
    message:
      'Đã dừng gửi tin chăm sóc khách. Kiểm tra template_id và ánh xạ tham số trong cài đặt chiến dịch.',
  },
  UNCERTAIN: {
    title: 'Zalo: có tin không rõ đã gửi hay chưa quá 24 giờ',
    message:
      'Các tin ở trạng thái UNKNOWN không tự gửi lại. Kiểm tra trên ZBS và xử lý tay nếu cần.',
  },
  WITHDRAW_NO_PHONE: {
    title: 'Khách rút đồng ý nhận tin trên Zalo nhưng chưa tìm được SĐT',
    message:
      'Zalo chỉ gửi user_id. Hãy tìm khách và bật cờ không nhận tin cho SĐT của khách.',
  },
};

/** Gửi cảnh báo vận hành Zalo cho admin (tài khoản `admin@liouni.com`, `admin-*@liouni.com`) và người nhận thêm. */
@Injectable()
export class CareAlertService {
  private readonly logger = new Logger(CareAlertService.name);
  private readonly lastSentAt = new Map<string, number>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly publisher: NotificationsPublisherService,
  ) {}

  /** `dedupeKey` mặc định là loại cảnh báo; truyền khóa riêng khi mỗi sự kiện cần báo riêng. */
  async alert(
    kind: CareAlertKind,
    options: {
      detail?: string;
      extraUserIds?: string[];
      dedupeKey?: string;
      now?: Date;
    } = {},
  ): Promise<boolean> {
    const key = options.dedupeKey ?? kind;
    const now = (options.now ?? new Date()).getTime();
    const last = this.lastSentAt.get(key);
    if (last !== undefined && now - last < CARE_ALERT_COOLDOWN_MS) return false;
    this.lastSentAt.set(key, now);

    const userIds = [
      ...new Set([
        ...(await this.adminUserIds()),
        ...(options.extraUserIds ?? []),
      ]),
    ];
    const text = ALERT_TEXT[kind];
    this.logger.warn(`Cảnh báo chăm sóc khách: ${kind}`);
    if (userIds.length === 0) return false;
    const payload: NotificationPayload = {
      title: text.title,
      message: options.detail
        ? `${text.message} Chi tiết: ${options.detail}`
        : text.message,
      type:
        kind === 'UNCERTAIN' || kind === 'WITHDRAW_NO_PHONE'
          ? 'WARNING'
          : 'ERROR',
      extraData: { kind },
      target: { module: CUSTOMER_CARE_ALERT_TARGET, id: kind },
    };
    await this.publisher.createForUsers(userIds, payload);
    return true;
  }

  /** Lỗi đã hết (vd token mới) thì cho phép báo lại ngay lần sau. */
  reset(kind: CareAlertKind): void {
    this.lastSentAt.delete(kind);
  }

  async notifyUsers(
    userIds: string[],
    payload: NotificationPayload,
  ): Promise<void> {
    const ids = [...new Set(userIds)];
    if (ids.length > 0) await this.publisher.createForUsers(ids, payload);
  }

  async notifyAdmins(payload: NotificationPayload): Promise<void> {
    await this.notifyUsers(await this.adminUserIds(), payload);
  }

  private async adminUserIds(): Promise<string[]> {
    const rows: { id: string; email: string | null }[] =
      await this.dataSource.query(
        `SELECT id, email FROM users_management
         WHERE is_deleted = false AND status = 'ACTIVE' AND email ILIKE 'admin%@liouni.com'`,
      );
    return rows.filter((r) => isAdminEmail(r.email)).map((r) => r.id);
  }
}
