import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  AbstractPostingFlowService,
  type PostingScope,
  type PostingSourcePort,
} from '@/v2/core/flows/posting';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { CashflowPostingSourceAdapter } from '../adapters/cashflow-posting-source.adapter';
import { InvoicePostingSourceAdapter } from '../adapters/invoice-posting-source.adapter';
import { StockIssuePostingSourceAdapter } from '../adapters/stock-issue-posting-source.adapter';

/** Khoảng ngày mở khi đồng bộ theo id: `sync` bắt buộc có khoảng ngày. */
const STOCK_SYNC_FROM = '1900-01-01';
const STOCK_SYNC_TO = '2999-12-31';

/**
 * Ghép nguồn hóa đơn, dòng tiền và phiếu xuất kho garage vào lõi điều phối hạch toán.
 * Nghe `DOCUMENT_CHANGED` để dựng lại bút toán của chứng từ vừa đổi.
 */
@Injectable()
export class PostingFlowService
  extends AbstractPostingFlowService
  implements OnModuleInit
{
  protected readonly sources: PostingSourcePort[];

  constructor(
    @InjectDataSource() dataSource: DataSource,
    idempotency: FlowIdempotencyStore,
    rules: PostingRuleReaderService,
    journal: JournalEntryCommandService,
    invoices: InvoicePostingSourceAdapter,
    cashflow: CashflowPostingSourceAdapter,
    private readonly bus: FlowEventBus,
    private readonly stockIssues: StockIssuePostingSourceAdapter,
  ) {
    super(dataSource, idempotency, rules, journal);
    this.sources = [invoices, cashflow, this.stockIssues];
  }

  onModuleInit(): void {
    this.bus.subscribe('DOCUMENT_CHANGED', 'posting-flow-finance', (event) =>
      event.scope === 'STOCK'
        ? this.syncStockQuietly(event.ids, event.actorId)
        : this.refreshQuietly(event.scope, event.ids, event.actorId),
    );
  }

  /**
   * Phiếu xuất kho vừa ghi sổ, hủy hoặc đổi liên kết hóa đơn. Khác hóa đơn và dòng tiền, phiếu xuất
   * do hệ thống sinh nên bút toán chờ duyệt cũng tự sinh. Phiếu không còn hiệu lực: bút toán chờ duyệt
   * bị từ chối, bút toán đã ghi sổ bị đánh dấu lệch nguồn. Không bao giờ ném lỗi.
   */
  async syncStockQuietly(
    ids: string[],
    actorId: string | null = null,
  ): Promise<void> {
    if (!ids.length) return;
    try {
      const meta = { actorId, idempotencyKey: null, dryRun: false, note: null };
      const { issues } = await this.sync(
        'STOCK',
        { dateFrom: STOCK_SYNC_FROM, dateTo: STOCK_SYNC_TO, ids },
        meta,
      );
      if (issues.length) {
        this.logger.warn(
          `Không dựng được ${issues.length} bút toán STOCK: ${issues[0].message}`,
        );
      }
      await this.dataSource.transaction(async (manager) => {
        for (const id of new Set(ids)) {
          if (await this.stockIssues.load(manager, 'STOCK_ISSUE', id)) continue;
          const latest = await this.journal.findLatest(
            manager,
            'STOCK_ISSUE',
            id,
          );
          if (latest?.status === 'PENDING') {
            await this.journal.reject(
              manager,
              latest.id,
              actorId,
              'Phiếu xuất kho đã hủy hoặc không còn giá trị.',
            );
          } else if (latest?.status === 'POSTED' && !latest.isStale) {
            await this.journal.setStale(manager, latest.id, true);
          }
        }
      });
    } catch (error) {
      this.logger.warn(
        `Không dựng lại được bút toán STOCK: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Gọi sau khi lưu chứng từ. Không bao giờ ném lỗi: chứng từ đã lưu, bút toán dựng lại được
   * bằng nút tạo bút toán.
   */
  async refreshQuietly(
    scope: PostingScope,
    ids: string[],
    actorId: string | null = null,
  ): Promise<void> {
    if (!ids.length) return;
    try {
      const { issues } = await this.refresh(scope, ids, actorId);
      if (issues.length) {
        this.logger.warn(
          `Không dựng lại được ${issues.length} bút toán ${scope}: ${issues[0].message}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Không dựng lại được bút toán ${scope}: ${(error as Error).message}`,
      );
    }
  }
}
