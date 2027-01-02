import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CompanyProfileManagementModule } from '@/v2/modules/company-profile-management/company-profile-management.module';

import { ExportJobsBankStatementsModule } from '@/v2/modules/export-jobs-bank-statements';
import { DocumentGraphFinanceModule } from '@/v2/modules/document-graph-finance/document-graph-finance.module';
import { JournalEntriesFinanceModule } from '@/v2/modules/journal-entries-finance/journal-entries-finance.module';
import { FileAttachment } from '@/v2/modules/file-attachments-management/entities/file-attachment.entity';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { PostingFlowFinanceModule } from '@/v2/modules/posting-flow-finance/posting-flow-finance.module';

import { PostingRulesFinanceModule } from '@/v2/modules/posting-rules-finance/posting-rules-finance.module';

import { CashflowAttachmentsFacade } from './cashflow-attachments.facade';
import { CashflowImportFacade } from './cashflow-import.facade';
import { CashflowOverviewFacade } from './cashflow-overview.facade';
import { CashflowMastersLookupModule } from './cashflow-masters-lookup.module';
import { CashflowVouchersManagementFacade } from './cashflow-vouchers-management.facade';
import { CashflowVouchersManagementWriteFacade } from './cashflow-vouchers-management-write.facade';
import { CashflowImportController } from './controllers/cashflow-import.controller';
import { CashflowManagementAttachmentsController } from './controllers/cashflow-management-attachments.controller';
import { CashflowManagementCommandController } from './controllers/cashflow-management-command.controller';
import { CashflowManagementExportController } from './controllers/cashflow-management-export.controller';
import { CashflowManagementReadController } from './controllers/cashflow-management-read.controller';
import { CashflowMasterBalancesController } from './controllers/cashflow-master-balances.controller';
import { CashflowMastersController } from './controllers/cashflow-masters.controller';
import { CashflowOverviewController } from './controllers/cashflow-overview.controller';
import { CashflowQuestionController } from './controllers/cashflow-question.controller';
import { CashflowInvoiceLink } from './entities/cashflow-invoice-link.entity';
import { CashflowVoucherManagement } from './entities/cashflow-voucher-management.entity';
import { CashflowAnalyticsService } from './services/cashflow-analytics.service';
import { CashflowB03ReportService } from './services/cashflow-b03-report.service';
import { CashflowImportFileOwnerPolicy } from './helpers/cashflow-import-file-owner.policy';
import { CashflowManagementFileOwnerPolicy } from './helpers/cashflow-management-file-owner.policy';
import { CashflowImportBatchService } from './services/cashflow-import-batch.service';
import { CashflowImportPreviewService } from './services/cashflow-import-preview.service';
import { CashflowImportReaderService } from './services/cashflow-import-reader.service';
import { CashflowImportService } from './services/cashflow-import.service';
import { CashflowStatementGapService } from './services/cashflow-statement-gap.service';
import { CashflowMasterBalanceService } from './services/cashflow-master-balance.service';
import { CashflowMasterService } from './services/cashflow-master.service';
import { CashflowOverviewService } from './services/cashflow-overview.service';
import { CashflowPartnerFlowService } from './services/cashflow-partner-flow.service';
import { CashflowPurposeAccountService } from './services/cashflow-purpose-account.service';
import { CashflowPostingService } from './services/cashflow-posting.service';
import { CashflowManagementCommandService } from './services/cashflow-management-command.service';
import { CashflowManagementDetailService } from './services/cashflow-management-detail.service';
import { CashflowManagementExportService } from './services/cashflow-management-export.service';
import { CashflowManagementQueryService } from './services/cashflow-management-query.service';
import { CashflowQuestionService } from './services/cashflow-question.service';
import { CashflowSourceAccessService } from './services/cashflow-source-access.service';
import {
  FinanceBankAccount,
  FinanceBankAccountBalance,
  FinanceCashBook,
  FinanceCashBookBalance,
  FinanceImportBatch,
  FinanceStatementFile,
} from './entities/finance-masters';
import { CashflowSuggestionService } from './services/cashflow-suggestion.service';
import { ManagementVoucherCodeService } from './services/management-voucher-code.service';

/**
 * Dòng tiền v2 (sao kê NH + sổ quỹ) trên lõi `cashflow-vouchers-core`. Route `api/v2/cashflow-vouchers-management`,
 * quyền `BANK_STATEMENTS` / `CASH_STATEMENTS` theo nguồn. M2: phần đọc; lệnh ghi + ranh giới V1 (`legacy/`) ở M3.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CashflowVoucherManagement,
      CashflowInvoiceLink,
      FinanceBankAccount,
      FinanceCashBook,
      FinanceBankAccountBalance,
      FinanceCashBookBalance,
      FinanceStatementFile,
      FinanceImportBatch,
      FileAttachment,
    ]),
    FileAttachmentsModule,
    DocumentGraphFinanceModule,
    JournalEntriesFinanceModule,
    PostingFlowFinanceModule,
    PostingRulesFinanceModule,
    ExportJobsBankStatementsModule,
    CashflowMastersLookupModule,
    CompanyProfileManagementModule,
  ],
  // Controller có route tĩnh (`bank-accounts`, `manual`, ...) đứng trước controller đọc có `GET :id`.
  controllers: [
    CashflowMastersController,
    CashflowMasterBalancesController,
    CashflowManagementExportController,
    CashflowImportController,
    CashflowManagementCommandController,
    CashflowManagementAttachmentsController,
    CashflowOverviewController,
    CashflowQuestionController,
    CashflowManagementReadController,
  ],
  providers: [
    CashflowManagementQueryService,
    CashflowManagementDetailService,
    CashflowAnalyticsService,
    CashflowB03ReportService,
    CashflowOverviewService,
    CashflowPartnerFlowService,
    CashflowOverviewFacade,
    CashflowSourceAccessService,
    CashflowVouchersManagementFacade,
    CashflowVouchersManagementWriteFacade,
    ManagementVoucherCodeService,
    CashflowManagementCommandService,
    CashflowImportFacade,
    CashflowImportReaderService,
    CashflowImportPreviewService,
    CashflowImportService,
    CashflowImportBatchService,
    CashflowStatementGapService,
    CashflowImportFileOwnerPolicy,
    CashflowManagementFileOwnerPolicy,
    CashflowAttachmentsFacade,
    CashflowMasterService,
    CashflowMasterBalanceService,
    CashflowPostingService,
    CashflowPurposeAccountService,
    CashflowManagementExportService,
    CashflowSuggestionService,
    CashflowQuestionService,
  ],
  exports: [
    CashflowManagementQueryService,
    CashflowSourceAccessService,
    CashflowManagementCommandService,
  ],
})
export class CashflowVouchersManagementModule {}
