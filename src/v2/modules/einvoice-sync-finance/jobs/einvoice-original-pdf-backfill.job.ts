import { Injectable, Logger } from '@nestjs/common';

import { isInvoiceCronEnabled } from '@/common/utils/cron.util';
import type { GdtDirection } from '@/v2/core/engines/einvoice-gdt';
import { ScheduledJob } from '@/v2/core/platform/scheduler';

import {
  EinvoiceOriginalPdfBatchService,
  type OriginalPdfBatchCounts,
} from '../services/einvoice-original-pdf-batch.service';

export const EINVOICE_ORIGINAL_PDF_BACKFILL_JOB_NAME =
  'einvoice-original-pdf-backfill';
/** Phút 40 mỗi giờ, giờ Việt Nam (so le với cron đồng bộ Cổng Thuế ở phút 15). */
export const EINVOICE_ORIGINAL_PDF_BACKFILL_CRON = '0 40 * * * *';
export const ORIGINAL_PDF_BACKFILL_DEFAULT_LIMIT = 100;

/** Số hóa đơn mỗi chiều mỗi lượt (`ORIGINAL_PDF_BACKFILL_LIMIT`, mặc định 100, `0` là tắt). */
export function resolveBackfillLimit(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '')
    return ORIGINAL_PDF_BACKFILL_DEFAULT_LIMIT;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0
    ? Math.floor(n)
    : ORIGINAL_PDF_BACKFILL_DEFAULT_LIMIT;
}

export type BackfillResult =
  | { skipped: true; reason: 'cron-disabled' | 'limit-zero' }
  | Record<GdtDirection, OriginalPdfBatchCounts | 'busy' | 'error'>;

/**
 * Tải bù PDF gốc theo lô cho hóa đơn cũ: mua vào rồi bán ra, mỗi chiều tối đa
 * `ORIGINAL_PDF_BACKFILL_LIMIT` hóa đơn (chế độ `backfill` của batch). Khóa PDF của chiều đang bận
 * (lượt tay hay hook) thì bỏ qua chiều đó lượt này. Lượt ghi vào bảng lượt với `trigger = cron`.
 */
@Injectable()
export class EinvoiceOriginalPdfBackfillJob extends ScheduledJob {
  readonly jobName = EINVOICE_ORIGINAL_PDF_BACKFILL_JOB_NAME;
  readonly cron = EINVOICE_ORIGINAL_PDF_BACKFILL_CRON;
  readonly timeZone = 'Asia/Ho_Chi_Minh';
  private readonly logger = new Logger(EinvoiceOriginalPdfBackfillJob.name);

  constructor(private readonly batch: EinvoiceOriginalPdfBatchService) {
    super();
  }

  async run(): Promise<BackfillResult> {
    if (!isInvoiceCronEnabled())
      return { skipped: true, reason: 'cron-disabled' };
    const limit = resolveBackfillLimit(process.env.ORIGINAL_PDF_BACKFILL_LIMIT);
    if (limit === 0) return { skipped: true, reason: 'limit-zero' };

    const result = {} as Record<
      GdtDirection,
      OriginalPdfBatchCounts | 'busy' | 'error'
    >;
    for (const direction of ['IN', 'OUT'] as GdtDirection[]) {
      try {
        const counts = await this.batch.runIfIdle({
          direction,
          backfill: true,
          skipEmpty: true,
          limit,
          trigger: 'cron',
        });
        result[direction] = counts ?? 'busy';
        if (counts?.total)
          this.logger.log(
            `Tải bù PDF gốc ${direction}: ${counts.success}/${counts.total} thành công, ${counts.failed} lỗi.`,
          );
      } catch (err) {
        result[direction] = 'error';
        this.logger.error(
          `Tải bù PDF gốc ${direction} lỗi: ${(err as Error).message}`,
        );
      }
    }
    return result;
  }
}
