import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FinanceInvoice } from './entities/finance-invoice.entity';
import { FinanceInvoiceItem } from './entities/finance-invoice-item.entity';
import { FinanceInvoiceController } from './controllers/finance-invoice.controller';
import { FinanceInvoicesService } from './invoices-finance.service';
import { FinanceInvoiceCommandService } from './services/finance-invoice-command.service';
import { FinanceInvoiceQueryService } from './services/finance-invoice-query.service';
import { InvoicesCoreModule } from '@/v2/core/data/invoices/invoices-core.module';
import { R2Module } from '@/r2/r2.module';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { InvoiceAttachmentsController } from './controllers/invoice-attachments.controller';
import { InvoiceLinesController } from './controllers/invoice-lines.controller';
import { InvoiceDocumentsController } from './controllers/invoice-documents.controller';
import { InvoiceFileOwnerPolicy } from './helpers/invoice-file-owner.policy';
import { InvoiceLinesQueryService } from './services/invoice-lines-query.service';
import { InvoiceDocumentsQueryService } from './services/invoice-documents-query.service';
import { InvoiceRelationQueryService } from './services/invoice-relation-query.service';
import { InvoiceSuggestionService } from './services/invoice-suggestion.service';
import { DocumentGraphFinanceModule } from '@/v2/modules/document-graph-finance/document-graph-finance.module';
import { JournalEntriesFinanceModule } from '@/v2/modules/journal-entries-finance/journal-entries-finance.module';
import { PostingRulesFinanceModule } from '@/v2/modules/posting-rules-finance/posting-rules-finance.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([FinanceInvoice, FinanceInvoiceItem]),
    InvoicesCoreModule,
    R2Module,
    FileAttachmentsModule,
    DocumentGraphFinanceModule,
    JournalEntriesFinanceModule,
    PostingRulesFinanceModule,
  ],
  controllers: [
    // Đứng trước FinanceInvoiceController: route `lines` phải khớp trước `:id`
    InvoiceLinesController,
    FinanceInvoiceController,
    InvoiceAttachmentsController,
    InvoiceDocumentsController,
  ],
  providers: [
    FinanceInvoicesService,
    FinanceInvoiceQueryService,
    FinanceInvoiceCommandService,
    InvoiceFileOwnerPolicy,
    InvoiceSuggestionService,
    InvoiceDocumentsQueryService,
    InvoiceLinesQueryService,
    InvoiceRelationQueryService,
  ],
  exports: [FinanceInvoicesService],
})
export class FinanceInvoicesModule {}

export { FinanceInvoicesModule as InvoicesModule };
