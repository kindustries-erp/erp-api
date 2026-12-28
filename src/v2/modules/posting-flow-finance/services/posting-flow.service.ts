import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import {
  AbstractPostingFlowService,
  type JournalSourceType,
  type PostingScope,
  type PostingSourcePort,
} from '@/v2/core/flows/posting';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { CashflowPostingSourceAdapter } from '../adapters/cashflow-posting-source.adapter';
import { InvoicePostingSourceAdapter } from '../adapters/invoice-posting-source.adapter';
import { StockPostingSourceAdapter } from '../adapters/stock-posting-source.adapter';
import { invoiceAccrualFrom } from '../helpers/pending-invoice-accrual';

/** Khoảng ngày mở khi đồng bộ theo id: `sync` bắt buộc có khoảng ngày. */
const STOCK_SYNC_FROM = '1900-01-01';
const STOCK_SYNC_TO = '2999-12-31';

/**
 * Nguồn có thể mất hiệu lực rồi có lại: phiếu dịch vụ gắn rồi bỏ hóa đơn bán, phiếu chi theo đơn mua gắn rồi
 * gỡ sao kê.
 */
const REVIVABLE_SOURCES: ReadonlySet<JournalSourceType> = new Set([
  'SERVICE_CASE',
  'GARAGE_PAYMENT',
]);

/**
 * Ghép nguồn hóa đơn, dòng tiền và nhóm kho garage vào lõi điều phối hạch toán.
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
    private readonly journals: JournalEntryCommandService,
    invoices: InvoicePostingSourceAdapter,
    cashflow: CashflowPostingSourceAdapter,
    private readonly bus: FlowEventBus,
    private readonly stock: StockPostingSourceAdapter,
  ) {
    super(dataSource, idempotency, rules, journals);
    this.sources = [invoices, cashflow, stock];
  }

  onModuleInit(): void {
    this.bus.subscribe('DOCUMENT_CHANGED', 'posting-flow-finance', (event) =>
      this.onDocumentChanged(event.scope, event.ids, event.actorId),
    );
  }

  private async onDocumentChanged(
    scope: PostingScope,
    ids: string[],
    actorId: string | null,
  ): Promise<void> {
    if (scope === 'STOCK') return this.syncStockQuietly(ids, actorId);
    if (scope === 'INVOICE')
      await this.createMissingQuietly(scope, ids, actorId);
    await this.refreshQuietly(scope, ids, actorId);
    if (scope === 'INVOICE') await this.syncInvoiceCases(ids, actorId);
  }

  /**
   * Hóa đơn bán ra đổi hiệu lực (hủy, xóa, thay thế) làm phiếu dịch vụ gắn nó thành có hoặc không có hóa đơn:
   * dựng lại bút toán doanh thu và giá vốn của các phiếu đó.
   */
  private async syncInvoiceCases(
    invoiceIds: string[],
    actorId: string | null,
  ): Promise<void> {
    if (!invoiceIds.length) return;
    try {
      const rows: { id: string }[] = await this.dataSource.query(
        `WITH linked AS (SELECT DISTINCT case_id FROM case_invoice_links_garage
                          WHERE link_type = 'OUT' AND invoice_id = ANY($1::uuid[]))
         SELECT case_id AS id FROM linked
         UNION ALL
         SELECT v.id FROM garage_stock_issues v JOIN linked ON linked.case_id = v.source_id
          WHERE v.source_type = 'GARAGE_CASE' AND v.is_deleted = false`,
        [invoiceIds],
      );
      await this.syncStockQuietly(
        rows.map((row) => row.id),
        actorId,
      );
    } catch (error) {
      this.logger.warn(
        `Không dựng lại được bút toán phiếu dịch vụ theo hóa đơn: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Chứng từ nhóm kho vừa ghi sổ, hủy, hoặc phiếu dịch vụ vừa hoàn thành hay đổi liên kết hóa đơn. Khác hóa đơn
   * và dòng tiền, bút toán chờ duyệt của nhóm này tự sinh. Nguồn không còn hiệu lực thì bút toán chờ duyệt
   * được gỡ, bút toán đã ghi sổ chỉ bị đánh dấu lệch nguồn: kế toán phải hủy trước, hệ thống không tự sửa sổ.
   * Không bao giờ ném lỗi.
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
          for (const type of this.stock.sourceTypes) {
            await this.retireInactive(manager, type, id, actorId);
          }
        }
      });
    } catch (error) {
      this.logger.warn(
        `Không dựng lại được bút toán STOCK: ${(error as Error).message}`,
      );
    }
    await this.refreshAccrualInvoices(ids, actorId);
  }

  /**
   * Phiếu nhập hoặc phiếu dịch vụ đổi thì số treo chờ hóa đơn đổi theo: làm mới bút toán đang có của hóa đơn mua
   * gắn đơn mua đó hoặc đã khớp phiếu đó, và hóa đơn bán gắn phiếu dịch vụ. Không tạo bút toán mới.
   */
  private async refreshAccrualInvoices(
    ids: string[],
    actorId: string | null,
  ): Promise<void> {
    if (!invoiceAccrualFrom()) return;
    try {
      const rows: { id: string }[] = await this.dataSource.query(
        `SELECT k.invoice_id AS id FROM case_invoice_links_garage k
          WHERE k.link_type = 'OUT' AND k.case_id = ANY($1::uuid[])
         UNION
         SELECT o.supplier_invoice_id FROM goods_receipts_garage r
           JOIN proc_orders_garage o ON o.id = r.garage_procurement_order_id
          WHERE r.id = ANY($1::uuid[]) AND o.supplier_invoice_id IS NOT NULL
         UNION
         SELECT l.invoice_id FROM goods_receipt_invoice_matches_garage x
           JOIN invoice_item_links_garage l ON l.id = x.link_id
           JOIN goods_receipt_lines_garage rl ON rl.id = x.receipt_line_id
          WHERE rl.garage_goods_receipt_id = ANY($1::uuid[]) AND x.removed_at IS NULL`,
        [ids],
      );
      await this.refreshQuietly(
        'INVOICE',
        rows.map((row) => row.id),
        actorId,
      );
    } catch (error) {
      this.logger.warn(
        `Không làm mới được bút toán hóa đơn theo số treo: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Hóa đơn vừa lưu mà chưa có bút toán thì tự sinh bút toán chờ duyệt, kế toán không cần bấm đồng bộ.
   * Hóa đơn đã có bút toán do `refresh` dựng lại sau đó. Không bao giờ ném lỗi.
   */
  private async createMissingQuietly(
    scope: PostingScope,
    ids: string[],
    actorId: string | null,
  ): Promise<void> {
    if (!ids.length) return;
    try {
      const meta = { actorId, idempotencyKey: null, dryRun: false, note: null };
      const { issues } = await this.sync(
        scope,
        { dateFrom: STOCK_SYNC_FROM, dateTo: STOCK_SYNC_TO, ids },
        meta,
      );
      if (issues.length) {
        this.logger.warn(
          `Không tự sinh được ${issues.length} bút toán ${scope}: ${issues[0].message}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Không tự sinh được bút toán ${scope}: ${(error as Error).message}`,
      );
    }
  }

  private async retireInactive(
    manager: EntityManager,
    type: JournalSourceType,
    id: string,
    actorId: string | null,
  ): Promise<void> {
    const live = await this.journal.findLive(manager, type, id);
    if (!live.length) return;
    if (await this.stock.load(manager, type, id)) return;
    const revivable = REVIVABLE_SOURCES.has(type);
    if (revivable && live.every((e) => e.status === 'PENDING')) {
      // Gỡ hẳn thay vì từ chối: nguồn có hiệu lực lại thì bút toán phải sinh lại được.
      await this.journals.unpostSource(manager, type, id, actorId);
      return;
    }
    for (const entry of live) {
      if (entry.status === 'POSTED') {
        if (!entry.isStale) {
          await this.journal.setStale(manager, entry.id, true);
        }
        continue;
      }
      if (revivable) {
        // Bút toán cặp đã ghi sổ: phần chờ duyệt vẫn gỡ hẳn để sinh lại được.
        await this.journal.discard(manager, entry.id);
        continue;
      }
      await this.journal.reject(
        manager,
        entry.id,
        actorId,
        'Chứng từ kho đã hủy hoặc không còn giá trị.',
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
