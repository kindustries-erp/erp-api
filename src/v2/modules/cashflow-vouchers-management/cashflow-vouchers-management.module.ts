import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AccountingCoreModule } from '@/accounting-core/accounting-core.module';
import { ExportJobsBankStatementsModule } from '@/v2/modules/export-jobs-bank-statements';

import {
  AccountClassificationRule,
  ChartOfAccount,
} from '@/v2/modules/chart-of-accounts-management';

import { CashflowMastersLookupModule } from './cashflow-masters-lookup.module';
import { CashflowVouchersManagementFacade } from './cashflow-vouchers-management.facade';
import { CashflowVouchersManagementWriteFacade } from './cashflow-vouchers-management-write.facade';
import { CashflowAccountMappingController } from './controllers/cashflow-account-mapping.controller';
import { CashflowManagementCommandController } from './controllers/cashflow-management-command.controller';
import { CashflowManagementExportController } from './controllers/cashflow-management-export.controller';
import { CashflowManagementReadController } from './controllers/cashflow-management-read.controller';
import { CashflowMasterBalancesController } from './controllers/cashflow-master-balances.controller';
import { CashflowMastersController } from './controllers/cashflow-masters.controller';
import { CashflowInvoiceLink } from './entities/cashflow-invoice-link.entity';
import { CashflowVoucherManagement } from './entities/cashflow-voucher-management.entity';
import { LegacyBankTransactionMirrorService } from './legacy/legacy-bank-transaction-mirror.service';
import { LegacyBankTransactionProjectorService } from './legacy/legacy-bank-transaction-projector.service';
import { CashflowRuleCommandService } from './services/cashflow-rule-command.service';
import { CashflowRuleQueryService } from './services/cashflow-rule-query.service';
import { CashflowAnalyticsService } from './services/cashflow-analytics.service';
import { CashflowImportService } from './services/cashflow-import.service';
import { CashflowMasterBalanceService } from './services/cashflow-master-balance.service';
import { CashflowMasterService } from './services/cashflow-master.service';
import { CashflowPartnerJournalService } from './services/cashflow-partner-journal.service';
import { CashflowPostingService } from './services/cashflow-posting.service';
import { CashflowManagementCommandService } from './services/cashflow-management-command.service';
import { CashflowManagementDetailService } from './services/cashflow-management-detail.service';
import { CashflowManagementExportService } from './services/cashflow-management-export.service';
import { CashflowManagementQueryService } from './services/cashflow-management-query.service';
import { CashflowSourceAccessService } from './services/cashflow-source-access.service';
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
      AccountClassificationRule,
      ChartOfAccount,
    ]),
    AccountingCoreModule,
    ExportJobsBankStatementsModule,
    CashflowMastersLookupModule,
  ],
  // Controller có route tĩnh (`bank-accounts`, `manual`, ...) đứng trước controller đọc có `GET :id`.
  controllers: [
    CashflowMastersController,
    CashflowMasterBalancesController,
    CashflowManagementExportController,
    CashflowAccountMappingController,
    CashflowManagementCommandController,
    CashflowManagementReadController,
  ],
  providers: [
    CashflowManagementQueryService,
    CashflowManagementDetailService,
    CashflowAnalyticsService,
    CashflowSourceAccessService,
    CashflowVouchersManagementFacade,
    CashflowVouchersManagementWriteFacade,
    ManagementVoucherCodeService,
    CashflowManagementCommandService,
    CashflowImportService,
    CashflowMasterService,
    CashflowMasterBalanceService,
    CashflowPostingService,
    CashflowPartnerJournalService,
    CashflowManagementExportService,
    LegacyBankTransactionMirrorService,
    LegacyBankTransactionProjectorService,
    CashflowRuleQueryService,
    CashflowRuleCommandService,
    CashflowSuggestionService,
  ],
  exports: [
    CashflowManagementQueryService,
    CashflowSourceAccessService,
    LegacyBankTransactionProjectorService,
    CashflowManagementCommandService,
    CashflowPartnerJournalService,
  ],
})
export class CashflowVouchersManagementModule {}
