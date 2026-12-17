import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  AbstractPostingFlowService,
  type PostingScope,
  type PostingSourcePort,
} from '@/v2/core/posting-flow-core';
import { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { CashflowPostingSourceAdapter } from '../adapters/cashflow-posting-source.adapter';
import { InvoicePostingSourceAdapter } from '../adapters/invoice-posting-source.adapter';

/** Ghép nguồn hóa đơn và dòng tiền vào lõi điều phối hạch toán. Kho nối thêm một adapter ở đây. */
@Injectable()
export class PostingFlowService extends AbstractPostingFlowService {
  protected readonly sources: PostingSourcePort[];
  private readonly logger = new Logger(PostingFlowService.name);

  constructor(
    @InjectDataSource() dataSource: DataSource,
    rules: PostingRuleReaderService,
    journal: JournalEntryCommandService,
    invoices: InvoicePostingSourceAdapter,
    cashflow: CashflowPostingSourceAdapter,
  ) {
    super(dataSource, rules, journal);
    this.sources = [invoices, cashflow];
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
      const errors = await this.refresh(scope, ids, actorId);
      if (errors.length) {
        this.logger.warn(
          `Không dựng lại được ${errors.length} bút toán ${scope}: ${errors[0].message}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Không dựng lại được bút toán ${scope}: ${(error as Error).message}`,
      );
    }
  }
}
