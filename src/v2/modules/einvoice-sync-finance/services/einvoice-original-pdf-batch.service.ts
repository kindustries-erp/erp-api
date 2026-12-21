import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  formatInvoiceProgressRef,
  type GdtDirection,
} from '@/v2/core/engines/einvoice-gdt';
import type { PdfFailKind } from '@/v2/core/engines/einvoice-gdt/original-pdf';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';

import { runPool } from '../original-pdf/original-pdf.helper';
import { EinvoiceOriginalPdfService } from './einvoice-original-pdf.service';
import { EinvoiceSyncLock } from './einvoice-sync-lock.service';
import { EinvoiceSyncProgress } from './einvoice-sync-progress.service';
import { EinvoiceSyncRunReporter } from './einvoice-sync-run-reporter';

export const ORIGINAL_PDF_CONCURRENCY = 3;
export const ORIGINAL_PDF_RUN_TYPE = 'original-pdf';

/** Job tải bù thử lại lỗi tạm tối đa ngần này lần, mỗi lần cách nhau ít nhất ngần này giờ. */
export const BACKFILL_MAX_ATTEMPTS = 3;
export const BACKFILL_RETRY_AFTER_HOURS = 6;

export const originalPdfLockKey = (direction: GdtDirection) =>
  `einvoice-original-pdf:${direction}`;

export interface OriginalPdfBatchCounts {
  total: number;
  success: number;
  failed: number;
  skipped: number;
}

export interface OriginalPdfBatchParams {
  direction: GdtDirection;
  /** YYYY-MM-DD, theo ngày lập hóa đơn. */
  dateFrom?: string;
  dateTo?: string;
  /** Chỉ xét các hóa đơn này (hook sau đồng bộ). */
  ids?: string[];
  /** Thử lại cả hóa đơn đã lỗi (`pdf_source = 'failed'`). */
  includeFailed?: boolean;
  /**
   * Chế độ job tải bù: hóa đơn chưa thử lần nào, và hóa đơn lỗi tạm (`retryable`) còn lượt thử,
   * lần thử trước đã quá {@link BACKFILL_RETRY_AFTER_HOURS} giờ. Mua vào phải có XML. Bỏ qua `manual`, `not_found`.
   */
  backfill?: boolean;
  /** Không có hóa đơn nào thì không mở lượt (không ghi bảng lượt). Dùng cho job tải bù. */
  skipEmpty?: boolean;
  limit?: number;
  /** Dùng chung `runId` của lượt đồng bộ để terminal hiện cùng một luồng. */
  runId?: string;
  /** Nguồn khởi chạy; hook sau đồng bộ truyền `hook`. Mặc định `manual`. */
  trigger?: 'manual' | 'hook' | 'cron';
  /** Người bấm tải (lượt tay). */
  userId?: string | null;
  /** false: không phát dòng `done` (lượt cha tự kết thúc). */
  finish?: boolean;
  onProgress?: (counts: OriginalPdfBatchCounts) => unknown;
}

export interface OriginalPdfBatchStart {
  runId: string;
  total: number;
  completion: Promise<OriginalPdfBatchCounts>;
}

const FAIL_KIND_LABEL: Record<PdfFailKind, string> = {
  retryable: 'sẽ tự thử lại',
  manual: 'cần tải tay',
  not_found: 'cổng không có HĐ',
};

/** Nhãn loại lỗi trên dòng terminal, vd. ` [cần tải tay]`. */
export const failKindTag = (kind: PdfFailKind | null | undefined) =>
  kind ? ` [${FAIL_KIND_LABEL[kind]}]` : '';

const DIRECTION_LABEL: Record<GdtDirection, string> = {
  IN: 'mua vào',
  OUT: 'bán ra',
};

/**
 * Tải PDF gốc theo lô cho một chiều: khóa advisory theo chiều (409 khi bận), chọn hóa đơn chưa có PDF
 * từ `finance_invoices`, chạy song song 3, lỗi từng hóa đơn không làm hỏng lượt, mỗi hóa đơn một dòng SSE `stage: 'pdf'`.
 */
@Injectable()
export class EinvoiceOriginalPdfBatchService {
  private readonly logger = new Logger(EinvoiceOriginalPdfBatchService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly pdf: EinvoiceOriginalPdfService,
    private readonly lock: EinvoiceSyncLock,
    private readonly progress: EinvoiceSyncProgress,
  ) {}

  /** Chọn hóa đơn cần tải, mới nhất trước. */
  findCandidates(params: OriginalPdfBatchParams): Promise<FinanceInvoice[]> {
    if (params.ids && params.ids.length === 0) return Promise.resolve([]);
    const qb = this.dataSource
      .getRepository(FinanceInvoice)
      .createQueryBuilder('inv')
      .where('inv.isDeleted = false')
      .andWhere('inv.direction = :direction', { direction: params.direction })
      .andWhere('inv.pdfFileKey IS NULL');
    if (params.backfill) {
      qb.andWhere(
        `(inv.pdfSource IS NULL OR (inv.pdfSource = 'failed' AND inv.pdfFailKind = 'retryable'
          AND inv.pdfAttempts < :maxAttempts
          AND (inv.pdfAttemptedAt IS NULL OR inv.pdfAttemptedAt < now() - make_interval(hours => :retryHours))))`,
        {
          maxAttempts: BACKFILL_MAX_ATTEMPTS,
          retryHours: BACKFILL_RETRY_AFTER_HOURS,
        },
      );
      if (params.direction === 'IN') qb.andWhere('inv.xmlFileKey IS NOT NULL');
    } else if (!params.includeFailed) {
      qb.andWhere("(inv.pdfSource IS NULL OR inv.pdfSource <> 'failed')");
    }
    if (params.ids) qb.andWhere('inv.id IN (:...ids)', { ids: params.ids });
    if (params.dateFrom)
      qb.andWhere('inv.invoiceDate >= :from', { from: params.dateFrom });
    if (params.dateTo)
      qb.andWhere('inv.invoiceDate <= :to', { to: params.dateTo });
    qb.orderBy('inv.invoiceDate', 'DESC').addOrderBy('inv.id', 'ASC');
    if (params.limit && params.limit > 0) qb.take(params.limit);
    return qb.getMany();
  }

  /** Giữ khóa, chọn hóa đơn rồi chạy nền. Trả `runId` ngay để web mở terminal. Khóa bận thì 409. */
  async start(params: OriginalPdfBatchParams): Promise<OriginalPdfBatchStart> {
    const run = new EinvoiceSyncRunReporter(
      this.progress,
      ORIGINAL_PDF_RUN_TYPE,
      params.direction,
      params.runId,
      {
        kind: 'original-pdf',
        trigger: params.trigger ?? 'manual',
        startedBy: params.userId ?? null,
      },
    );
    const release = await this.lock.acquireKey(
      originalPdfLockKey(params.direction),
      `Đang có lượt tải PDF gốc hóa đơn ${DIRECTION_LABEL[params.direction]} khác, vui lòng chờ.`,
      run.runId,
    );
    let invoices: FinanceInvoice[];
    try {
      invoices = await this.findCandidates(params);
    } catch (err) {
      await release();
      throw err;
    }
    if (!invoices.length && params.skipEmpty) {
      await release();
      const counts = { total: 0, success: 0, failed: 0, skipped: 0 };
      return {
        runId: run.runId,
        total: 0,
        completion: Promise.resolve(counts),
      };
    }
    const completion = this.process(run, invoices, params).finally(release);
    return { runId: run.runId, total: invoices.length, completion };
  }

  /** Như `start` nhưng chờ xong. Khóa bận thì trả `null` (hook không chặn lượt đồng bộ). */
  async runIfIdle(
    params: OriginalPdfBatchParams,
  ): Promise<OriginalPdfBatchCounts | null> {
    try {
      const started = await this.start(params);
      return await started.completion;
    } catch (err) {
      if (err instanceof ConflictException) return null;
      throw err;
    }
  }

  private async process(
    run: EinvoiceSyncRunReporter,
    invoices: FinanceInvoice[],
    params: OriginalPdfBatchParams,
  ): Promise<OriginalPdfBatchCounts> {
    const counts: OriginalPdfBatchCounts = {
      total: invoices.length,
      success: 0,
      failed: 0,
      skipped: 0,
    };
    const finish = params.finish !== false;
    const total = invoices.length;
    run.line({
      stage: 'pdf',
      message: total
        ? `Tải PDF gốc cho ${total} hóa đơn ${DIRECTION_LABEL[params.direction]}`
        : 'Không có hóa đơn nào cần tải PDF gốc',
      current: 0,
      total,
    });
    let done = 0;
    let crashed: Error | null = null;
    try {
      await runPool(invoices, ORIGINAL_PDF_CONCURRENCY, async (invoice) => {
        const ref = formatInvoiceProgressRef({
          invoiceNo: invoice.invoiceNo,
          serialNo: invoice.serialNo,
          partnerName:
            params.direction === 'IN' ? invoice.sellerName : invoice.buyerName,
        });
        const result = await this.pdf.downloadOne(invoice, {
          countAttempt: true,
        });
        done += 1;
        if (result.skipped) counts.skipped += 1;
        else if (result.success) counts.success += 1;
        else counts.failed += 1;
        run.line({
          stage: 'pdf',
          currentItem: ref,
          invoiceId: invoice.id,
          current: done,
          total,
          level: result.skipped ? 'info' : result.success ? 'success' : 'warn',
          message: result.skipped
            ? 'Bỏ qua: đã có PDF tải tay'
            : result.success
              ? `Đã tải PDF gốc (${result.via ?? 'NCC'})`
              : `Không tải được PDF gốc${failKindTag(result.pdfFailKind)}: ${result.pdfError ?? 'lỗi không rõ'}`,
        });
        await Promise.resolve(params.onProgress?.({ ...counts })).catch(
          () => undefined,
        );
      });
    } catch (err) {
      crashed = err as Error;
      this.logger.error(
        `Lượt tải PDF gốc ${run.runId} lỗi: ${crashed.message}`,
      );
    }
    const summary = `PDF gốc: ${counts.success} thành công, ${counts.failed} lỗi${counts.skipped ? `, ${counts.skipped} bỏ qua` : ''} / ${total} hóa đơn`;
    if (crashed) {
      const message = `Tải PDF gốc dừng giữa chừng: ${crashed.message}`;
      if (finish) run.finish(message, 'error');
      else run.line({ stage: 'pdf', message, level: 'error' });
      throw crashed;
    }
    const level = counts.failed ? 'warn' : 'success';
    if (finish) run.finish(summary, level);
    else run.line({ stage: 'pdf', message: summary, level });
    return counts;
  }
}
