import { BadRequestException, Injectable, Logger } from '@nestjs/common';

import { sleep } from '@/common/utils/delay.util';
import {
  formatInvoiceProgressRef,
  GdtDirection,
  GdtSession,
  GdtTokenExpiredError,
} from '@/v2/core/engines/einvoice-gdt';
import { NotificationsPublisherService } from '@/v2/modules/notifications-inbox';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';

import { listAndStoreRange } from '../helpers/gdt-list-store.helper';
import { InvoiceSyncHookRegistry } from '../invoice-sync-hook.registry';
import { EinvoiceBranchResolver } from './einvoice-branch-resolver.service';
import {
  DetailSyncOptions,
  EinvoiceDetailSyncService,
} from './einvoice-detail-sync.service';
import {
  EinvoiceInvoiceStore,
  IdentityConflict,
} from './einvoice-invoice-store.service';
import { EinvoiceSyncLock } from './einvoice-sync-lock.service';
import { EinvoiceSyncProgress } from './einvoice-sync-progress.service';
import { EinvoiceSyncRunReporter } from './einvoice-sync-run-reporter';
import { GdtSessionService } from './gdt-session.service';

export interface SyncRangeInput {
  direction: GdtDirection;
  dateFrom: string;
  dateTo: string;
  token?: string;
  cookies?: string;
  /** Người bấm đồng bộ: nhận thông báo khi lượt lỗi hoặc thiếu. */
  actorId?: string;
  /** Chờ xong bước lưu danh sách (cron); phần tải chi tiết vẫn chạy nền. */
  waitForCompletion?: boolean;
  /** Id lượt do client tạo trước khi gọi, để nghe SSE từ dòng đầu. */
  runId?: string;
}

export interface SyncRangeResult {
  totalItemsFetched: number;
  totalFromPortal: number;
  pagesFetched: number;
  imported: number;
  skipped: number;
  direction: GdtDirection;
  errors: string[];
  failedSegments?: string[];
  truncatedWindows?: number;
  identityConflicts?: IdentityConflict[];
  xmlDownloadQueued: number;
  note?: string;
  /** Id lượt chạy, dùng lọc sự kiện SSE `portal/progress`. */
  runId?: string;
}

/** Chờ giữa hai hóa đơn khi tải chi tiết hàng loạt (4–7 giây như V1). */
const defaultDetailDelay = () => Math.round((4 + Math.random() * 3) * 1000);

/**
 * Đồng bộ hóa đơn từ Cổng HĐĐT vào `finance_invoices` (V2 làm chủ), mirror về V1 cùng transaction.
 * Dùng cho cron V2 và các route portal của V1 (ủy quyền sang đây).
 */
/** Nhả khóa đúng một lần dù được gọi ở cả nhánh hook lẫn `finally`. */
const releaseOnce = (fn: () => Promise<void>) => {
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    await fn();
  };
};

@Injectable()
export class EinvoiceGdtSyncService {
  private readonly logger = new Logger(EinvoiceGdtSyncService.name);
  /** Ghi đè trong test để không phải chờ. */
  detailDelayMs: () => number = defaultDetailDelay;

  constructor(
    private readonly sessions: GdtSessionService,
    private readonly store: EinvoiceInvoiceStore,
    private readonly details: EinvoiceDetailSyncService,
    private readonly branches: EinvoiceBranchResolver,
    private readonly lock: EinvoiceSyncLock,
    private readonly progress: EinvoiceSyncProgress,
    private readonly hooks: InvoiceSyncHookRegistry,
    private readonly notifications: NotificationsPublisherService,
  ) {}

  get progress$() {
    return this.progress.progress$;
  }

  async syncRange(input: SyncRangeInput): Promise<SyncRangeResult> {
    const { direction, dateFrom, dateTo } = input;
    if (!dateFrom || !dateTo)
      throw new BadRequestException('dateFrom and dateTo are required');
    // YYYY-MM-DD nên so sánh chuỗi đúng thứ tự thời gian
    if (dateFrom > dateTo)
      throw new BadRequestException('dateFrom không được sau dateTo');

    const run = new EinvoiceSyncRunReporter(
      this.progress,
      'bulk',
      direction,
      input.runId,
      {
        kind: 'gdt-range',
        trigger: input.actorId ? 'manual' : 'cron',
        startedBy: input.actorId ?? null,
      },
    );
    const session = await this.sessions.ensureSession(input);
    const release = releaseOnce(await this.lock.acquire(direction, run.runId));
    run.line({
      stage: 'session',
      level: 'success',
      message: `Phiên Cổng Thuế hợp lệ, đã giữ khóa đồng bộ ${direction} (${dateFrom} → ${dateTo}).`,
    });

    const task = async (): Promise<SyncRangeResult> => {
      let detailStarted = false;
      try {
        const {
          result,
          pendingIds,
          session: lastSession,
        } = await this.listAndStore(input, session, run);
        detailStarted = true;
        void this.runDetails(pendingIds, lastSession, { xml: 'always' }, run)
          .then(async (done) => {
            // Nhả khóa đồng bộ trước hook: hook chậm (PDF gốc) không chặn lượt đồng bộ kế tiếp.
            await release();
            await this.runHooks(
              run,
              'range',
              direction,
              done,
              pendingIds.length,
              input,
            );
          })
          .catch((err) => {
            this.logger.error(
              `Tải chi tiết nền lỗi: ${(err as Error).message}`,
            );
            run.finish(`Lượt đồng bộ dừng: ${(err as Error).message}`, 'error');
          })
          .finally(() => release());
        await this.notifyIncomplete(input.actorId, result);
        return { ...result, runId: run.runId };
      } catch (err) {
        this.logger.error(
          `Đồng bộ hóa đơn ${direction} lỗi: ${(err as Error).message}`,
        );
        run.finish(`Lượt đồng bộ lỗi: ${(err as Error).message}`, 'error');
        if (input.actorId) {
          await this.notifications.createForUser(input.actorId, {
            title: 'Lỗi đồng bộ hóa đơn',
            message: `Tiến trình đồng bộ hóa đơn bị lỗi: ${(err as Error).message}`,
            type: 'ERROR',
          });
        }
        throw err;
      } finally {
        if (!detailStarted) await release();
      }
    };

    if (input.waitForCompletion) return task();

    task().catch(() => undefined);
    return {
      totalItemsFetched: 0,
      totalFromPortal: 0,
      pagesFetched: 0,
      imported: 0,
      skipped: 0,
      direction,
      errors: [],
      xmlDownloadQueued: 0,
      note: 'Tiến trình đồng bộ đang chạy ngầm trên máy chủ. Vui lòng chờ ít phút.',
      runId: run.runId,
    };
  }

  /**
   * Chạy hook sau commit rồi đóng lượt; lỗi hook chỉ ghi log (registry đã nuốt).
   * `detailTotal` là số hóa đơn cần tải chi tiết, lớn hơn `invoiceIds` khi có hóa đơn lỗi.
   */
  private async runHooks(
    run: EinvoiceSyncRunReporter,
    trigger: 'range' | 'bulk',
    direction: GdtDirection,
    invoiceIds: string[],
    detailTotal: number,
    range?: { dateFrom: string; dateTo: string },
  ): Promise<void> {
    run.line({
      stage: 'hooks',
      message: `Chạy xử lý sau đồng bộ (sổ phụ tùng, phân loại) cho ${invoiceIds.length} hóa đơn...`,
    });
    await this.hooks.run({
      trigger,
      direction,
      invoiceIds,
      dateFrom: range?.dateFrom,
      dateTo: range?.dateTo,
      progress$: this.progress.progress$,
      runId: run.runId,
    });
    const failed = detailTotal - invoiceIds.length;
    if (failed > 0) {
      run.finish(
        `Hoàn tất lượt đồng bộ ${direction}, ${failed}/${detailTotal} hóa đơn lỗi chi tiết.`,
        'warn',
      );
      return;
    }
    run.finish(`Hoàn tất lượt đồng bộ ${direction}.`);
  }

  private listAndStore(
    input: SyncRangeInput,
    session: GdtSession,
    run: EinvoiceSyncRunReporter,
  ) {
    const deps = {
      client: this.sessions.client,
      branches: this.branches,
      store: this.store,
      logger: this.logger,
    };
    return listAndStoreRange(deps, input, session, run);
  }

  private async notifyIncomplete(
    actorId: string | undefined,
    result: SyncRangeResult,
  ) {
    const failed = result.failedSegments ?? [];
    if (failed.length === 0) return;
    this.logger.warn(
      `Đồng bộ thiếu ${failed.length} phần: ${failed.slice(0, 5).join('; ')}`,
    );
    if (!actorId) return;
    await this.notifications.createForUser(actorId, {
      title: 'Đồng bộ hóa đơn chưa đầy đủ',
      message: `Cổng thuế báo lỗi ở ${failed.length} phần nên chưa lấy được. Vui lòng đồng bộ lại sau. Ví dụ: ${failed[0]}`,
      type: 'WARNING',
    });
  }

  /**
   * Tải chi tiết lần lượt từng hóa đơn. Token hết hạn giữa chừng: đăng nhập lại một lần rồi làm tiếp;
   * không đăng nhập được thì dừng. Trả id đã xử lý xong.
   */
  private async runDetails(
    ids: string[],
    session: GdtSession,
    options: DetailSyncOptions,
    run: EinvoiceSyncRunReporter,
  ): Promise<string[]> {
    const total = ids.length;
    const done: string[] = [];
    if (total === 0) return done;
    let active = session;

    for (const [idx, id] of ids.entries()) {
      const invoice = await this.store.findById(id);
      if (!invoice) continue;
      const report = run.forItem(
        formatInvoiceProgressRef({
          invoiceNo: invoice.invoiceNo,
          serialNo: invoice.serialNo,
          partnerName:
            invoice.direction === 'IN' ? invoice.sellerName : invoice.buyerName,
        }),
        id,
      );
      const pos = `(${idx + 1}/${total})`;
      report({
        stage: 'detail',
        total,
        current: idx,
        message: `${pos} Tải chi tiết & XML...`,
      });
      const fail = (e: unknown) => {
        this.logger.error(
          `Lỗi tải chi tiết ${invoice.invoiceNo}: ${(e as Error).message}`,
        );
        report({
          stage: 'detail',
          level: 'error',
          message: `${pos} Lỗi: ${(e as Error).message}`,
        });
      };
      const once = async () => {
        await this.details.syncOne(invoice, active, { ...options, report });
        done.push(id);
        report({
          stage: 'detail',
          level: 'success',
          current: idx + 1,
          message: `${pos} Xong.`,
        });
      };
      try {
        await once();
      } catch (err) {
        if (!(err instanceof GdtTokenExpiredError)) {
          fail(err);
        } else {
          report({
            stage: 'session',
            level: 'warn',
            message: 'Token hết hạn giữa chừng, đăng nhập lại...',
          });
          const renewed = await this.sessions.relogin();
          if (!renewed) {
            this.logger.warn(
              'Token hết hạn khi tải chi tiết và không đăng nhập lại được, dừng.',
            );
            report({
              stage: 'session',
              level: 'error',
              message: 'Không đăng nhập lại được, dừng tải chi tiết.',
            });
            break;
          }
          active = renewed;
          await once().catch(fail);
        }
      }
      if (idx + 1 < total) await sleep(this.detailDelayMs());
    }

    run.line({
      stage: 'detail',
      level: done.length === total ? 'success' : 'warn',
      current: done.length,
      message: `Tải chi tiết xong ${done.length}/${total} hóa đơn.`,
    });
    return done;
  }

  /**
   * Đồng bộ chi tiết một hóa đơn (nút "Đồng bộ" ở màn hình hóa đơn). Chưa cấu hình tài khoản
   * hoặc không đăng nhập được thì bỏ qua, trả hóa đơn hiện tại.
   */
  async syncDetail(
    id: string,
    token?: string,
    cookies?: string,
  ): Promise<FinanceInvoice | null> {
    const invoice = await this.store.findById(id);
    if (!invoice) return null;

    let session: GdtSession;
    try {
      session = await this.sessions.ensureSession({ token, cookies });
    } catch (err) {
      this.logger.warn(
        `Bỏ qua đồng bộ chi tiết ${invoice.invoiceNo}: ${(err as Error).message}`,
      );
      return invoice;
    }

    await this.details.syncOne(invoice, session, { xml: 'when-needed' });
    await this.hooks.run({
      trigger: 'detail',
      direction: invoice.direction as GdtDirection,
      invoiceIds: [id],
      progress$: this.progress.progress$,
    });
    return this.store.findById(id);
  }

  /** Tải lại chi tiết/XML cho mọi hóa đơn Cổng của một chiều còn thiếu (chạy nền, giữ khóa). */
  async bulkDownloadXml(
    token: string | undefined,
    cookies: string | undefined,
    direction: GdtDirection,
    runId?: string,
    actorId?: string,
  ): Promise<{ message: string; count: number; runId?: string }> {
    const meta = {
      kind: 'xml-refetch' as const,
      trigger: 'manual' as const,
      startedBy: actorId ?? null,
    };
    let session: GdtSession;
    try {
      session = await this.sessions.ensureSession({ token, cookies });
    } catch {
      throw new BadRequestException('Token portal là bắt buộc.');
    }

    const invoices = await this.store.findIncomplete(direction);
    if (invoices.length === 0) {
      const message =
        'Không có hóa đơn nào thiếu XML hoặc Diễn giải cần tải lại.';
      if (runId) {
        new EinvoiceSyncRunReporter(
          this.progress,
          'bulk',
          direction,
          runId,
          meta,
        ).finish(message, 'info');
      }
      return { message, count: 0, runId };
    }

    const run = new EinvoiceSyncRunReporter(
      this.progress,
      'bulk',
      direction,
      runId,
      meta,
    );
    const release = releaseOnce(await this.lock.acquire(direction, run.runId));
    run.line({
      stage: 'session',
      level: 'success',
      total: invoices.length,
      message: `Tải lại chi tiết & XML cho ${invoices.length} hóa đơn ${direction} còn thiếu.`,
    });
    void this.runDetails(
      invoices.map((i) => i.id),
      session,
      { xml: 'always' },
      run,
    )
      .then(async (done) => {
        await release();
        await this.runHooks(run, 'bulk', direction, done, invoices.length);
      })
      .catch((err) => {
        this.logger.error(`Tải hàng loạt lỗi: ${(err as Error).message}`);
        run.finish(`Lượt tải lại dừng: ${(err as Error).message}`, 'error');
      })
      .finally(() => release());

    return {
      message: `Đang tải lại XML ngầm cho ${invoices.length} hóa đơn. Vui lòng chờ ít phút.`,
      count: invoices.length,
      runId: run.runId,
    };
  }
}
