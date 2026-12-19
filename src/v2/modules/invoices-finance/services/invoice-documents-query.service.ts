import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import type { TraceabilityGraphDto } from '@/common/dto/document-traceability.dto';
import { DocumentTraceabilityService } from '@/common/services/document-traceability.service';
import { JournalEntryQueryService } from '@/v2/modules/journal-entries-finance/services/journal-entry-query.service';

import { INVOICE_MESSAGES } from '../invoice-messages';
import { InvoiceQueryService } from './finance-invoice-query.service';

/** Chứng từ gắn với một hóa đơn (chỉ đọc). Luôn kiểm hóa đơn còn tồn tại trước. */
@Injectable()
export class InvoiceDocumentsQueryService {
  constructor(
    private readonly invoices: InvoiceQueryService,
    private readonly journal: JournalEntryQueryService,
    private readonly traceability: DocumentTraceabilityService,
  ) {}

  /** Bút toán đang chờ hoặc đã ghi sổ của hóa đơn; `null` khi chưa hạch toán. */
  async journalEntry(id: string) {
    await this.requireInvoice(id);
    return this.journal.findLiveBySource('INVOICE', id);
  }

  /** Service sơ đồ bỏ qua che dữ liệu khi không có user id, nên thiếu id thì từ chối. */
  async traceabilityGraph(
    id: string,
    userId: string | undefined,
  ): Promise<TraceabilityGraphDto> {
    if (!userId) throw new ForbiddenException('Không xác định được người dùng');
    await this.requireInvoice(id);
    return this.traceability.getInvoiceTraceabilityGraph(id, { sub: userId });
  }

  private async requireInvoice(id: string): Promise<void> {
    if (!(await this.invoices.findById(id)))
      throw new NotFoundException(INVOICE_MESSAGES.NOT_FOUND);
  }
}
