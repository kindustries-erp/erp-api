import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FinanceInvoice } from './entities/finance-invoice.entity';
import { FinanceInvoiceItem } from './entities/finance-invoice-item.entity';
import { FinanceInvoiceController } from './controllers/finance-invoice.controller';
import { FinanceInvoicesService } from './invoices-finance.service';
import { FinanceInvoiceCommandService } from './services/finance-invoice-command.service';
import { FinanceInvoiceQueryService } from './services/finance-invoice-query.service';
import { InvoicesCoreModule } from '@/v2/core/invoices-core/invoices-core.module';
import { R2Module } from '@/r2/r2.module';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { InvoiceAttachmentsController } from './controllers/invoice-attachments.controller';
import { InvoiceFileOwnerPolicy } from './helpers/invoice-file-owner.policy';
import { InvoiceAccountMappingController } from './controllers/invoice-account-mapping.controller';
import { InvoiceRuleCommandService } from './services/invoice-rule-command.service';
import { InvoiceRuleQueryService } from './services/invoice-rule-query.service';
import { InvoiceSuggestionService } from './services/invoice-suggestion.service';
import {
  AccountClassificationRule,
  ChartOfAccount,
} from '@/v2/modules/chart-of-accounts-management';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FinanceInvoice,
      FinanceInvoiceItem,
      AccountClassificationRule,
      ChartOfAccount,
    ]),
    InvoicesCoreModule,
    R2Module,
    FileAttachmentsModule,
  ],
  // `account-mappings` đứng trước controller có `GET :id`.
  controllers: [
    InvoiceAccountMappingController,
    FinanceInvoiceController,
    InvoiceAttachmentsController,
  ],
  providers: [
    FinanceInvoicesService,
    FinanceInvoiceQueryService,
    FinanceInvoiceCommandService,
    InvoiceFileOwnerPolicy,
    InvoiceRuleQueryService,
    InvoiceRuleCommandService,
    InvoiceSuggestionService,
  ],
  exports: [FinanceInvoicesService],
})
export class FinanceInvoicesModule {}

export { FinanceInvoicesModule as InvoicesModule };
