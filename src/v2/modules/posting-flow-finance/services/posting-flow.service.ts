import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  AbstractPostingFlowService,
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
}
