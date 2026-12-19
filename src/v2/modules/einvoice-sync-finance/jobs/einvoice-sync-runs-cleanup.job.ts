import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { ScheduledJob } from '@/v2/core/platform/scheduler';

export const EINVOICE_SYNC_RUNS_CLEANUP_JOB_NAME = 'einvoice-sync-runs-cleanup';
/** 03:45 mỗi ngày, giờ Việt Nam (so le với các job dọn khác). */
export const EINVOICE_SYNC_RUNS_CLEANUP_CRON = '0 45 3 * * *';
/** Giữ lượt và log đồng bộ trong ngần này ngày. */
export const EINVOICE_SYNC_RUNS_RETENTION_DAYS = 30;

/**
 * Xóa lượt đồng bộ đã kết thúc cũ hơn 30 ngày; log của lượt xóa theo `ON DELETE CASCADE`.
 * Không đụng lượt còn `running`.
 */
@Injectable()
export class EinvoiceSyncRunsCleanupJob extends ScheduledJob {
  readonly jobName = EINVOICE_SYNC_RUNS_CLEANUP_JOB_NAME;
  readonly cron = EINVOICE_SYNC_RUNS_CLEANUP_CRON;
  readonly timeZone = 'Asia/Ho_Chi_Minh';
  private readonly logger = new Logger(EinvoiceSyncRunsCleanupJob.name);

  constructor(private readonly dataSource: DataSource) {
    super();
  }

  /** Trả số lượt đã xóa. */
  async run(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(
      now.getTime() - EINVOICE_SYNC_RUNS_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    const res = await this.dataSource.query(
      `DELETE FROM "einvoice_sync_runs_finance"
       WHERE "status" <> 'running' AND "started_at" < $1`,
      [cutoff],
    );
    const deleted = Array.isArray(res) ? Number(res[1] ?? 0) : 0;
    this.logger.log(
      `Đã xóa ${deleted} lượt đồng bộ hóa đơn bắt đầu trước ${cutoff.toISOString()}.`,
    );
    return deleted;
  }
}
