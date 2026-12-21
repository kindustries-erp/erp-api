import { Module } from '@nestjs/common';

import { DocumentGraphService } from '@/v2/core/engines/document-graph';
import { InvoiceRelationQueryService } from '@/v2/modules/invoices-finance/services/invoice-relation-query.service';

import { FinanceDocumentReader } from './services/finance-document.reader';
import { FinanceGraphReader } from './services/finance-graph.reader';
import { FinanceGraphService } from './services/finance-graph.service';

/**
 * Bộ đọc sơ đồ chứng từ liên kết dùng chung cho phiếu dịch vụ, hóa đơn và dòng tiền V2. Chỉ dùng câu SQL
 * đọc của `cases-garage`, không import `CasesGarageModule`, để các module kia import được mà không bị vòng.
 */
@Module({
  providers: [
    DocumentGraphService,
    InvoiceRelationQueryService,
    FinanceDocumentReader,
    FinanceGraphReader,
    FinanceGraphService,
  ],
  exports: [FinanceGraphService],
})
export class DocumentGraphFinanceModule {}
