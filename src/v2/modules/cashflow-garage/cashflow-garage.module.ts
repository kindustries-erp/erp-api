import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management';
import { CashflowVoucherAttachmentsController } from './controllers/cashflow-voucher-attachments.controller';
import { CashflowVoucherCommandsController } from './controllers/cashflow-voucher-commands.controller';
import { CashflowVouchersGarageExportController } from './controllers/cashflow-vouchers-garage-export.controller';
import { CashflowVouchersGarageController } from './controllers/cashflow-vouchers-garage.controller';
import { DebtAllocationsController } from './controllers/debt-allocations.controller';
import { DebtsExcessGarageController } from './controllers/debts-excess-garage.controller';
import { DebtsExportController } from './controllers/debts-export.controller';
import { DebtsGarageController } from './controllers/debts-garage.controller';
import { DebtsLedgerController } from './controllers/debts-ledger.controller';
import { GarageManagementLinkController } from './controllers/garage-management-link.controller';
import { CashflowPartnerGarage } from './entities/cashflow-partner-garage.entity';
import { CashflowVoucherCaseSplitGarage } from './entities/cashflow-voucher-case-split-garage.entity';
import { CashflowVoucherGarage } from './entities/cashflow-voucher-garage.entity';
import { CommissionSettlementGarage } from './entities/commission-settlement-garage.entity';
import { DebtAllocationGarage } from './entities/debt-allocation-garage.entity';
import { DebtGarage } from './entities/debt-garage.entity';
import { CashflowVoucherFileOwnerPolicy } from './helpers/cashflow-voucher-file-owner.policy';
import { CASE_DEBTS_REFRESHER } from '../cases-garage/ports/case-debts-refresher.port';
import { GarageAllocationSyncService } from './services/garage-allocation-sync.service';
import { CashflowPartnerGarageService } from './services/cashflow-partner-garage.service';
import { CashflowVoucherGarageAllocationService } from './services/cashflow-voucher-garage-allocation.service';
import { CashflowVoucherGarageCommandService } from './services/cashflow-voucher-garage-command.service';
import { CashflowVoucherGarageExportService } from './services/cashflow-voucher-garage-export.service';
import { CashflowVoucherGarageInsightService } from './services/cashflow-voucher-garage-insight.service';
import { CashflowVoucherGarageQueryService } from './services/cashflow-voucher-garage-query.service';
import { CustomerDebtQueryService } from './services/customer-debt-query.service';
import { DebtExcessCasesService } from './services/debt-excess-cases.service';
import { DebtGroupDetailService } from './services/debt-group-detail.service';
import { DebtLedgerQueryService } from './services/debt-ledger-query.service';
import { DebtPartyService } from './services/debt-party.service';
import { DebtsAnalyticsService } from './services/debts-analytics.service';
import { DebtsExportJobsService } from './services/debts-export-jobs.service';
import { GarageCaseDebtsRefresherService } from './services/garage-case-debts-refresher.service';
import { GarageDebtAllocationFlowService } from './services/garage-debt-allocation-flow.service';
import { GarageDebtLedgerProjector } from './services/garage-debt-ledger.projector';
import { GarageDebtOriginService } from './services/garage-debt-origin.service';
import { GarageDebtSettlementService } from './services/garage-debt-settlement.service';
import { GarageDebtsFlowEventsService } from './services/garage-debts-flow-events.service';
import { GarageDebtsFlowService } from './services/garage-debts-flow.service';
import { GarageManagementCandidatesService } from './services/garage-management-candidates.service';
import { GarageVoucherAllocationService } from './services/garage-voucher-allocation.service';
import { VoucherCaseDebtLinesService } from './services/voucher-case-debt-lines.service';
import { GarageVoucherCaseSplitService } from './services/garage-voucher-case-split.service';
import { GarageVoucherCodeService } from './services/garage-voucher-code.service';
import { GarageVoucherManagementLinkService } from './services/garage-voucher-management-link.service';
import { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';
import { NATIVE_CASE_DEBT_SYNC } from '@/v2/modules/cases-garage/helpers/native-case-debt.notify';
import { NativeCaseDebtSyncService } from './services/native-case-debt-sync.service';
import { StatementNettingGate } from './services/statement-netting.gate';
import { SupplierDebtQueryService } from './services/supplier-debt-query.service';
import { TimeHorizonCasesService } from './services/time-horizon-cases.service';

/**
 * Tài chính & công nợ garage v2 (`api/v2/cashflow-garage`):
 * phiếu thu chi, đối tượng, công nợ phải thu/phải trả, sổ nợ, phân bổ và xuất Excel nền.
 */
@Module({
  imports: [
    FileAttachmentsModule,
    TypeOrmModule.forFeature([
      CashflowVoucherGarage,
      CashflowPartnerGarage,
      CashflowVoucherCaseSplitGarage,
      DebtGarage,
      DebtAllocationGarage,
      CommissionSettlementGarage,
    ]),
  ],
  controllers: [
    // Trước controller có `vouchers/:id`, để `vouchers/management-candidates` không bị nhận nhầm là id.
    GarageManagementLinkController,
    CashflowVouchersGarageExportController,
    CashflowVouchersGarageController,
    CashflowVoucherAttachmentsController,
    CashflowVoucherCommandsController,
    DebtsExportController,
    DebtsLedgerController,
    DebtAllocationsController,
    DebtsGarageController,
    DebtsExcessGarageController,
  ],
  providers: [
    GarageVoucherCodeService,
    CashflowVoucherGarageCommandService,
    CashflowVoucherGarageQueryService,
    CashflowVoucherGarageInsightService,
    CashflowVoucherGarageAllocationService,
    CashflowVoucherGarageExportService,
    CashflowPartnerGarageService,
    CashflowVoucherFileOwnerPolicy,
    GarageVoucherCaseSplitService,
    VoucherCaseDebtLinesService,
    CustomerDebtQueryService,
    DebtGroupDetailService,
    SupplierDebtQueryService,
    DebtsAnalyticsService,
    TimeHorizonCasesService,
    DebtExcessCasesService,
    DebtsExportJobsService,
    DebtLedgerQueryService,
    DebtPartyService,
    GarageDebtOriginService,
    GarageDebtSettlementService,
    GarageDebtLedgerProjector,
    StatementNettingGate,
    GarageDebtsFlowEventsService,
    FlowIdempotencyStore,
    GarageVoucherAllocationService,
    GarageAllocationSyncService,
    GarageCaseDebtsRefresherService,
    {
      provide: CASE_DEBTS_REFRESHER,
      useExisting: GarageCaseDebtsRefresherService,
    },
    GarageDebtsFlowService,
    GarageDebtAllocationFlowService,
    GarageVoucherManagementLinkService,
    CashflowSourceAccessService,
    GarageManagementCandidatesService,
    NativeCaseDebtSyncService,
    { provide: NATIVE_CASE_DEBT_SYNC, useExisting: NativeCaseDebtSyncService },
  ],
  exports: [
    StatementNettingGate,
    CashflowVoucherGarageCommandService,
    CashflowVoucherGarageQueryService,
    CashflowPartnerGarageService,
    GarageVoucherCaseSplitService,
    CustomerDebtQueryService,
    SupplierDebtQueryService,
    DebtsAnalyticsService,
    TimeHorizonCasesService,
    GarageDebtOriginService,
    GarageDebtSettlementService,
    GarageDebtLedgerProjector,
    DebtLedgerQueryService,
    GarageDebtsFlowService,
    GarageDebtsFlowEventsService,
    FlowIdempotencyStore,
    GarageDebtAllocationFlowService,
    GarageVoucherManagementLinkService,
    GarageManagementCandidatesService,
    NativeCaseDebtSyncService,
  ],
})
export class CashflowGarageModule {}
