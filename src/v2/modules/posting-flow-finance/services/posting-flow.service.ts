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

/**
 * Ghép nguồn hóa đơn và dòng tiền vào lõi điều phối hạch toán. Kho nối thêm một adapter ở đây.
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
  ) {
    super(dataSource, idempotency, rules, journal);
    this.sources = [invoices, cashflow];
  }

  onModuleInit(): void {
    this.bus.subscribe('DOCUMENT_CHANGED', 'posting-flow-finance', (event) =>
      this.refreshQuietly(event.scope, event.ids, event.actorId),
    );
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
