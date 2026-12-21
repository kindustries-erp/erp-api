import { Injectable, Logger } from '@nestjs/common';

import {
  isAuthError,
  isGdtInvoiceCronEnabled,
  runSafeCronJob,
} from '@/common/utils/cron.util';
import { sleep } from '@/common/utils/delay.util';
import {
  GDT_CRON_LOOKBACK_DEFAULT_DAYS,
  GdtCronStateHelper,
  GdtDirection,
  getVietnamTodayIso,
  shiftIsoDate,
} from '@/v2/core/engines/einvoice-gdt';
import { ScheduledJob } from '@/v2/core/platform/scheduler';

import {
  EinvoiceGdtSyncService,
  SyncRangeResult,
} from '../services/einvoice-gdt-sync.service';
import {
  collectSyncProblems,
  EinvoiceSyncNotifier,
} from '../services/einvoice-sync-notifier.service';
import {
  GDT_TOKEN_EXPIRED,
  GDT_TOKEN_REQUIRED,
  GdtSessionService,
} from '../services/gdt-session.service';

export const EINVOICE_GDT_SYNC_JOB_NAME = 'einvoice-gdt-sync';
/** Phút 15 của các giờ 09–21, giờ Việt Nam (13 lượt/ngày, như cron V1 cũ). */
export const EINVOICE_GDT_SYNC_CRON = '0 15 9-21 * * *';

/** Số ngày quét lùi mỗi lượt (`GDT_CRON_LOOKBACK_DAYS`, mặc định 35). */
export function resolveLookbackDays(raw: string | undefined): number {
  const days = Number(raw ?? GDT_CRON_LOOKBACK_DEFAULT_DAYS);
  return Number.isFinite(days) && days >= 1
    ? Math.floor(days)
    : GDT_CRON_LOOKBACK_DEFAULT_DAYS;
}

const isSessionUnavailable = (err: unknown) =>
  [GDT_TOKEN_REQUIRED, GDT_TOKEN_EXPIRED].includes((err as Error)?.message);

/**
 * Cron đồng bộ hóa đơn từ Cổng HĐĐT (thay cron heartbeat của V1): kéo IN rồi OUT trong khoảng
 * `GDT_CRON_LOOKBACK_DAYS` ngày gần nhất. Chạy khi `isCronEnabled()` (scheduler) và
 * `ENABLE_INVOICE_CRON` không tắt, và không đang tạm dừng vì sai mật khẩu.
 */
@Injectable()
export class EinvoiceGdtSyncJob extends ScheduledJob {
  readonly jobName = EINVOICE_GDT_SYNC_JOB_NAME;
  readonly cron = EINVOICE_GDT_SYNC_CRON;
  readonly timeZone = 'Asia/Ho_Chi_Minh';
  private readonly logger = new Logger(EinvoiceGdtSyncJob.name);
  /** Chờ giữa lượt IN và OUT (giảm nguy cơ bị chặn). Ghi đè trong test. */
  betweenDirectionsMs = 5000;

  constructor(
    private readonly sync: EinvoiceGdtSyncService,
    private readonly sessions: GdtSessionService,
    private readonly notifier: EinvoiceSyncNotifier,
  ) {
    super();
  }

  async run(now: Date = new Date()) {
    return runSafeCronJob({
      jobName: 'GdtInvoiceSync',
      logger: this.logger,
      checkEnabled: () => isGdtInvoiceCronEnabled(),
      isPaused: () => GdtCronStateHelper.isPaused(),
      onAuthError: async (err) => {
        GdtCronStateHelper.pauseDueToAuthError();
        await this.notifier.passwordError(err?.message);
      },
      execute: () => this.syncBothDirections(now),
    });
  }

  private async syncBothDirections(now: Date) {
    try {
      await this.sessions.ensureSession();
    } catch (err) {
      if (!isSessionUnavailable(err)) throw err;
      this.logger.warn('Không có phiên Cổng Thuế dùng được, bỏ qua lượt này.');
      if (GdtCronStateHelper.isPaused()) await this.notifier.passwordError();
      else await this.notifier.tokenExpired();
      return { skipped: true };
    }

    const dateTo = getVietnamTodayIso(now);
    const dateFrom = shiftIsoDate(
      dateTo,
      -resolveLookbackDays(process.env.GDT_CRON_LOOKBACK_DAYS),
    );
    const results: Record<GdtDirection, SyncRangeResult | null> = {
      IN: null,
      OUT: null,
    };
    const errors: unknown[] = [];

    for (const direction of ['IN', 'OUT'] as GdtDirection[]) {
      if (direction === 'OUT') await sleep(this.betweenDirectionsMs);
      this.logger.log(
        `Đồng bộ hóa đơn ${direction} từ ${dateFrom} đến ${dateTo}...`,
      );
      try {
        results[direction] = await this.sync.syncRange({
          direction,
          dateFrom,
          dateTo,
          waitForCompletion: true,
        });
      } catch (err) {
        // Lỗi xác thực để runSafeCronJob tạm dừng cron.
        if (isAuthError(err)) throw err;
        errors.push(err);
        this.logger.error(
          `Đồng bộ ${direction} lỗi: ${(err as Error).message}`,
        );
      }
    }

    await this.notifier.incomplete(
      collectSyncProblems(
        [
          ['mua vào', results.IN],
          ['bán ra', results.OUT],
        ],
        errors,
      ),
    );
    await this.notifier.success([results.IN, results.OUT]);
    return results;
  }
}
