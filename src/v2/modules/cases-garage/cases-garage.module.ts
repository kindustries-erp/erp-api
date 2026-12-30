import { GarageCustomersModule } from '@/v2/modules/customers-garage/garage-customers.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { KgaraBranch } from '@/kgara-api-core/entities/kgara_branch.entity';
import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';
import { KgaraGrossProfit } from '@/kgara-api-core/entities/kgara_gross_profit.entity';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { ErpEntityAttributeValue } from '@/module-config/entities/erp_entity_attribute_value.entity';
import { ErpModuleAttributeDef } from '@/module-config/entities/erp_module_attribute_def.entity';
import { CaseGarage } from './entities/case-garage.entity';
import { CaseInvoiceLinkGarage } from './entities/case-invoice-link-garage.entity';
import { CaseLineGarage } from './entities/case-line-garage.entity';
import { CaseInvoiceLineGarage } from './entities/case-invoice-line-garage.entity';
import { CasesGarageInvoiceLinesController } from './controllers/cases-garage-invoice-lines.controller';
import { CaseInvoiceLineService } from './services/case-invoice-line.service';
import { EinvoiceDraftsFinanceModule } from '@/v2/modules/einvoice-drafts-finance/einvoice-drafts-finance.module';
import { CasesGarageEinvoiceDraftsController } from './controllers/cases-garage-einvoice-drafts.controller';
import { CaseEinvoiceDraftService } from './services/case-einvoice-draft.service';
import { CaseProgressLogGarage } from './entities/case-progress-log-garage.entity';
import { GARAGE_CASE_PROJECTOR } from '@/kgara-api-core/hub/case-projector.port';
import { CasesGarageService } from './cases-garage.service';
import { CasesGarageCommandsController } from './controllers/cases-garage-commands.controller';
import { CasesGarageController } from './controllers/cases-garage.controller';
import { CasesGarageFinancialsController } from './controllers/cases-garage-financials.controller';
import { CasesGarageLinkedInvoicesController } from './controllers/cases-garage-linked-invoices.controller';
import { CasesGarageConfigController } from './controllers/cases-garage-config.controller';
import { CasesGarageSyncController } from './controllers/cases-garage-sync.controller';
import { CaseSyncService } from './services/case-sync.service';
import { CaseExportService } from './services/case-export.service';
import { CaseProfitReportExportService } from './services/case-profit-report-export.service';
import { CaseExportJobsService } from './services/case-export-jobs.service';
import { CasesGarageExportController } from './controllers/cases-garage-export.controller';
import { LegacyCaseExportReader } from './legacy-source/legacy-case-export.reader';
import { LegacyCaseSync } from './legacy-source/legacy-case-sync.port';
import { CaseConfigCommandService } from './services/case-config-command.service';
import { CaseLinkedInvoiceCommandService } from './services/case-linked-invoice-command.service';
import { CaseConfigQueryService } from './services/case-config-query.service';
import { CaseDocumentsQueryService } from './services/case-documents-query.service';
import { DocumentGraphFinanceModule } from '@/v2/modules/document-graph-finance/document-graph-finance.module';
import { CaseFinancialsQueryService } from './services/case-financials-query.service';
import { CasesGarageWorkshopController } from './controllers/cases-garage-workshop.controller';
import { CaseProgressLogCommandService } from './services/case-progress-log-command.service';
import { CaseWorkshopQueryService } from './services/case-workshop-query.service';
import { CaseWorkshopCandidatesService } from './services/case-workshop-candidates.service';
import { CaseWorkshopTrackService } from './services/case-workshop-track.service';
import { CaseIntakeService } from './services/case-intake.service';
import { CaseWorkshopWorkersService } from './services/case-workshop-workers.service';
import { CaseCommandService } from './services/case-command.service';
import { CaseProgressCommandService } from './services/case-progress-command.service';
import { CaseProgressQueryService } from './services/case-progress-query.service';
import { CaseRevertService } from './services/case-revert.service';
import { CaseLineCommandService } from './services/case-line-command.service';
import { CaseProjectorService } from './services/case-projector.service';
import { CaseLineWriter } from './services/case-line-writer.service';
import { CaseColumnOptionsService } from './services/case-column-options.service';
import { CaseDetailQueryService } from './services/case-detail-query.service';
import { CaseCustomerQueryService } from './services/case-customer-query.service';
import { CaseServicesQueryService } from './services/case-services-query.service';
import { CaseListEnrichmentService } from './services/case-list-enrichment.service';
import { CaseListQueryService } from './services/case-list-query.service';
import { CasePlateSuggestService } from './services/case-plate-suggest.service';
import { LegacyCaseReader } from './legacy-source/legacy-case.reader';
import { GrossProfitReportService } from './services/gross-profit-report.service';
import { CasesDashboardGarageController } from './controllers/cases-dashboard-garage.controller';
import { CasesDashboardGarageExportController } from './controllers/cases-dashboard-garage-export.controller';
import { CaseDashboardFunnelQueryService } from './services/case-dashboard-funnel-query.service';
import { CaseDashboardKpiQueryService } from './services/case-dashboard-kpi-query.service';
import { CaseDashboardVehiclesQueryService } from './services/case-dashboard-vehicles-query.service';
import { CaseTabCountsService } from './services/case-tab-counts.service';
import { CaseQuestionController } from './controllers/case-question.controller';
import { CaseQuestionService } from './services/case-question.service';
import { CaseQuestionMatchService } from './services/case-question-match.service';
import { CasesDashboardGarageService } from './services/cases-dashboard-garage.service';
import { PeriodDebtQueryService } from './services/period-debt-query.service';
import { PeriodPnlQueryService } from './services/period-pnl-query.service';
import { CasePnlDetailService } from './services/case-pnl-detail.service';
import { PeriodCashflowQueryService } from './services/period-cashflow-query.service';
import { PeriodOpexSummaryService } from './services/period-opex-summary.service';
import { PeriodReportBuilderService } from './services/period-report-builder.service';
import { PeriodReportJobsService } from './services/period-report-jobs.service';
import { CustomerCareGarageModule } from '@/v2/modules/customer-care-garage/customer-care-garage.module';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { VehicleCheckTemplatesGarageModule } from '@/v2/modules/vehicle-check-templates-garage/vehicle-check-templates-garage.module';
import { VehicleReceptionController } from './controllers/vehicle-reception.controller';
import { VehicleReceptionPhotosController } from './controllers/vehicle-reception-photos.controller';
import { VehicleReceptionGarage } from './entities/vehicle-reception.entity';
import { VehicleReceptionCheckGarage } from './entities/vehicle-reception-check.entity';
import { VehicleReceptionPhotoGarage } from './entities/vehicle-reception-photo.entity';
import { VehicleReceptionFileOwnerPolicy } from './helpers/vehicle-reception-file-owner.policy';
import { VehicleReceptionQueryService } from './services/vehicle-reception-query.service';
import { VehicleReceptionCommandService } from './services/vehicle-reception-command.service';
import { VehicleReceptionWorkflowService } from './services/vehicle-reception-workflow.service';
import { VehicleReceptionCaseService } from './services/vehicle-reception-case.service';
import { VehicleReceptionPhotoService } from './services/vehicle-reception-photo.service';
import { VehicleReceptionsGarageService } from './vehicle-receptions-garage.service';

import { CasesGarageQuoteExportController } from './controllers/cases-garage-quote-export.controller';
import { CaseRepairQuoteExportService } from './services/case-repair-quote-export.service';
import { CompanyProfileManagementModule } from '@/v2/modules/company-profile-management';
import { FilesModule } from '@/files/files.module';
/**
 * Vụ việc garage v2: CRUD trên `cases_garage` + `case_lines_garage` (xe nhập tay `NATIVE`) và bản chiếu
 * xe KGARA_SYNC từ V1 qua `CaseProjectorService` (sửa đè ở v2 bằng `overrides`, không ghi ngược KGara). Route `api/v2/cases-garage`, quyền `GARAGE`
 * (READ/CREATE/UPDATE/DELETE). Lãi gộp vẫn đọc từ `kgara_*` (cùng UUID); sơ đồ chứng từ liên kết chỉ đọc bảng V2 qua module `document-graph-finance`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ErpModuleCategory,
      ErpModuleAttributeDef,
      ErpEntityAttributeValue,
      KgaraGrossProfit,
      KgaraBranch,
      CaseGarage,
      CaseInvoiceLinkGarage,
      CaseLineGarage,
      CaseInvoiceLineGarage,
      CaseProgressLogGarage,
      VehicleReceptionGarage,
      VehicleReceptionCheckGarage,
      VehicleReceptionPhotoGarage,
    ]),
    GarageCustomersModule,
    EinvoiceDraftsFinanceModule,
    DocumentGraphFinanceModule,
    VehicleCheckTemplatesGarageModule,
    FileAttachmentsModule,
    CustomerCareGarageModule,
    CompanyProfileManagementModule,
    FilesModule,
  ],
  // Controller ghi đứng trước để route tĩnh (`next-code`) không bị `GET :id` nuốt.
  controllers: [
    VehicleReceptionController,
    VehicleReceptionPhotosController,
    CasesDashboardGarageExportController,
    CasesDashboardGarageController,
    CasesGarageWorkshopController,
    CasesGarageCommandsController,
    CasesGarageFinancialsController,
    CasesGarageLinkedInvoicesController,
    CasesGarageInvoiceLinesController,
    CasesGarageEinvoiceDraftsController,
    CasesGarageConfigController,
    CasesGarageSyncController,
    CasesGarageExportController,
    CasesGarageQuoteExportController,
    CaseQuestionController,
    CasesGarageController,
  ],
  providers: [
    FlowIdempotencyStore,
    CaseRepairQuoteExportService,
    LegacyCaseReader,
    LegacyCaseSync,
    CaseSyncService,
    LegacyCaseExportReader,
    CaseExportService,
    CaseProfitReportExportService,
    CaseExportJobsService,
    CaseListEnrichmentService,
    CaseListQueryService,
    CasePlateSuggestService,
    CaseColumnOptionsService,
    CaseConfigCommandService,
    CaseLinkedInvoiceCommandService,
    CaseInvoiceLineService,
    CaseEinvoiceDraftService,
    CaseConfigQueryService,
    CaseDetailQueryService,
    CaseCustomerQueryService,
    CaseFinancialsQueryService,
    CaseDocumentsQueryService,
    GrossProfitReportService,
    CaseServicesQueryService,
    CasesGarageService,
    CaseCommandService,
    CaseLineCommandService,
    CaseLineWriter,
    CaseRevertService,
    CaseProgressCommandService,
    CaseProgressLogCommandService,
    CaseWorkshopQueryService,
    CaseWorkshopWorkersService,
    CaseWorkshopCandidatesService,
    CaseWorkshopTrackService,
    CaseIntakeService,
    CaseProgressQueryService,
    CaseProjectorService,
    { provide: GARAGE_CASE_PROJECTOR, useExisting: CaseProjectorService },
    CaseDashboardKpiQueryService,
    CaseDashboardFunnelQueryService,
    CaseDashboardVehiclesQueryService,
    CaseTabCountsService,
    CaseQuestionMatchService,
    CaseQuestionService,
    CasesDashboardGarageService,
    PeriodDebtQueryService,
    PeriodPnlQueryService,
    CasePnlDetailService,
    PeriodCashflowQueryService,
    PeriodOpexSummaryService,
    PeriodReportBuilderService,
    PeriodReportJobsService,
    VehicleReceptionQueryService,
    VehicleReceptionCommandService,
    VehicleReceptionWorkflowService,
    VehicleReceptionCaseService,
    VehicleReceptionPhotoService,
    VehicleReceptionFileOwnerPolicy,
    VehicleReceptionsGarageService,
  ],
  exports: [
    CaseQuestionMatchService,
    CaseCommandService,
    CaseLinkedInvoiceCommandService,
    CaseExportService,
    CaseListQueryService,
    CaseColumnOptionsService,
    CaseDetailQueryService,
    GrossProfitReportService,
    CaseServicesQueryService,
    CasesGarageService,
    CasesDashboardGarageService,
    VehicleReceptionsGarageService,
    CaseProjectorService,
    GARAGE_CASE_PROJECTOR,
    CasePnlDetailService,
  ],
})
export class CasesGarageModule {}
