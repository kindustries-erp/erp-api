import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

import {
  InvoiceSyncHookContext,
  InvoiceSyncHookRegistry,
} from '../invoice-sync-hook.registry';
import {
  EinvoiceOriginalPdfBatchService,
  ORIGINAL_PDF_RUN_TYPE,
} from '../services/einvoice-original-pdf-batch.service';
import { EinvoiceSyncProgress } from '../services/einvoice-sync-progress.service';
import { EinvoiceSyncRunReporter } from '../services/einvoice-sync-run-reporter';

export const ORIGINAL_PDF_HOOK = 'original-pdf';
/** Chạy sau mọi hook khác (sổ VinFast, phân loại AI) vì tải qua cổng NCC chậm. */
export const ORIGINAL_PDF_HOOK_ORDER = 100;
export const ORIGINAL_PDF_HOOK_DEFAULT_LIMIT = 50;
const HOOK_TRIGGERS = new Set<InvoiceSyncHookContext['trigger']>([
  'range',
  'detail',
  'xml',
]);

/** `ORIGINAL_PDF_HOOK_LIMIT`: số HĐ tối đa mỗi lượt, `0` tắt hook. */
export function originalPdfHookLimit(
  raw = process.env.ORIGINAL_PDF_HOOK_LIMIT,
) {
  if (raw === undefined || raw.trim() === '')
    return ORIGINAL_PDF_HOOK_DEFAULT_LIMIT;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0
    ? Math.floor(n)
    : ORIGINAL_PDF_HOOK_DEFAULT_LIMIT;
}

/**
 * Sau lượt đồng bộ Cổng Thuế (khoảng ngày, một HĐ) hoặc nhập XML: tự tải PDF gốc cho HĐ của lượt
 * chưa có PDF và chưa từng lỗi. Dùng `runId` của lượt để terminal hiện luôn bước PDF;
 * không phát `done` (lượt cha tự kết thúc). Đang có lượt tải PDF cùng chiều thì bỏ qua.
 */
@Injectable()
export class OriginalPdfHookRegistrar implements OnModuleInit {
  private readonly logger = new Logger(OriginalPdfHookRegistrar.name);

  constructor(
    private readonly registry: InvoiceSyncHookRegistry,
    private readonly batch: EinvoiceOriginalPdfBatchService,
    private readonly progress: EinvoiceSyncProgress,
  ) {}

  onModuleInit(): void {
    this.registry.register(
      ORIGINAL_PDF_HOOK,
      (ctx) => this.run(ctx),
      ORIGINAL_PDF_HOOK_ORDER,
    );
  }

  async run(ctx: InvoiceSyncHookContext): Promise<void> {
    const limit = originalPdfHookLimit();
    if (!limit || !HOOK_TRIGGERS.has(ctx.trigger) || !ctx.invoiceIds.length)
      return;
    // `detail` chạy trong request "Đồng bộ" một HĐ: tải PDF (có thể qua captcha) chạy nền để không giữ request.
    if (ctx.trigger === 'detail') {
      void this.download(ctx, limit).catch((err: Error) =>
        this.logger.error(
          `Tải PDF gốc sau đồng bộ chi tiết lỗi: ${err.message}`,
        ),
      );
      return;
    }
    await this.download(ctx, limit);
  }

  private async download(
    ctx: InvoiceSyncHookContext,
    limit: number,
  ): Promise<void> {
    const counts = await this.batch.runIfIdle({
      direction: ctx.direction,
      ids: ctx.invoiceIds,
      limit,
      runId: ctx.runId,
      finish: false,
      trigger: 'hook',
    });
    if (counts === null) {
      const message =
        'Bỏ qua tải PDF gốc: đang có lượt tải PDF gốc khác cùng chiều';
      this.logger.warn(message);
      new EinvoiceSyncRunReporter(
        this.progress,
        ORIGINAL_PDF_RUN_TYPE,
        ctx.direction,
        ctx.runId,
        { kind: 'original-pdf', trigger: 'hook' },
      ).line({ stage: 'pdf', message, level: 'warn' });
    }
  }
}
