import { Injectable, NotFoundException } from '@nestjs/common';

import type { TraceabilityGraphDto } from '@/common/dto/document-traceability.dto';
import { FinanceGraphService } from '@/v2/modules/document-graph-finance/services/finance-graph.service';
import { JournalEntryQueryService } from '@/v2/modules/journal-entries-finance/services/journal-entry-query.service';

import { INVOICE_MESSAGES } from '../invoice-messages';
import { InvoiceQueryService } from './finance-invoice-query.service';

/** Chứng từ gắn với một hóa đơn (chỉ đọc). Luôn kiểm hóa đơn còn tồn tại trước. */
@Injectable()
export class InvoiceDocumentsQueryService {
  constructor(
    private readonly invoices: InvoiceQueryService,
    private readonly journal: JournalEntryQueryService,
    private readonly graphs: FinanceGraphService,
  ) {}

  /** Bút toán đang chờ hoặc đã ghi sổ của hóa đơn; `null` khi chưa hạch toán. */
  async journalEntry(id: string) {
    await this.requireInvoice(id);
    return this.journal.findLiveBySource('INVOICE', id);
  }

  /** Sơ đồ chứng từ liên kết, chỉ đọc dữ liệu V2; lõi từ chối khi thiếu user id. */
  async traceabilityGraph(
    id: string,
    userId: string | undefined,
  ): Promise<TraceabilityGraphDto> {
    await this.requireInvoice(id);
    return this.graphs.build('INVOICE', id, userId);
  }

  private async requireInvoice(id: string): Promise<void> {
    if (!(await this.invoices.findById(id)))
      throw new NotFoundException(INVOICE_MESSAGES.NOT_FOUND);
  }
}
