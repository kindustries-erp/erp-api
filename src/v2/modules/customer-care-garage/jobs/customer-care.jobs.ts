import { Injectable, Logger } from '@nestjs/common';

import { ScheduledJob } from '@/v2/core/platform/scheduler';
import { ZaloTokenService } from '@/v2/modules/zalo-oa';
import { CareAlertService } from '../services/care-alert.service';
import { CareDispatchService } from '../services/care-dispatch.service';
import { CareEnqueueService } from '../services/care-enqueue.service';

const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

/** 08:00 mỗi ngày: xếp tin cảm ơn cho phiếu đến hạn (bù được 2 ngày lỡ). */
@Injectable()
export class CareEnqueueThanksJob extends ScheduledJob {
  readonly jobName = 'customer-care-garage-enqueue-thanks';
  readonly cron = '0 0 8 * * *';
  readonly timeZone = VN_TIMEZONE;

  constructor(private readonly enqueue: CareEnqueueService) {
    super();
  }

  run() {
    return this.enqueue.enqueueThanks();
  }
}

/** 10 phút một lần: gửi tin đến hạn (tự bỏ qua ngoài khung giờ cài đặt). */
@Injectable()
export class CareDispatchJob extends ScheduledJob {
  readonly jobName = 'customer-care-garage-dispatch';
  readonly cron = '0 */10 * * * *';
  readonly timeZone = VN_TIMEZONE;

  constructor(private readonly dispatch: CareDispatchService) {
    super();
  }

  run() {
    return this.dispatch.dispatchDue();
  }
}

/** 10 phút một lần: refresh token Zalo trước hạn 1 giờ; refresh bị từ chối thì báo admin (plan 7.1). */
@Injectable()
export class ZaloTokenRefreshJob extends ScheduledJob {
  readonly jobName = 'customer-care-garage-zalo-token-refresh';
  readonly cron = '0 */10 * * * *';
  readonly timeZone = VN_TIMEZONE;
  private readonly logger = new Logger(ZaloTokenRefreshJob.name);

  constructor(
    private readonly tokens: ZaloTokenService,
    private readonly alerts: CareAlertService,
  ) {
    super();
  }

  async run(): Promise<boolean> {
    if (!this.tokens.shouldRefresh()) return false;
    const ok = await this.tokens.refresh();
    if (ok) {
      this.alerts.reset('TOKEN');
    } else if (this.tokens.status === 'TOKEN_INVALID') {
      this.logger.error('Refresh token Zalo thất bại, báo admin.');
      await this.alerts.alert('TOKEN', {
        detail: this.tokens.getConnectionInfo().lastError ?? undefined,
      });
    }
    return ok;
  }
}
