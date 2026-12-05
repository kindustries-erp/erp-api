import { GarageCustomersModule } from '@/v2/modules/garage-customers/garage-customers.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { KgaraBranch } from '@/kgara-api-core/entities/kgara_branch.entity';
import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';
import { KgaraCaseLinkedInvoice } from '@/kgara-api-core/entities/kgara_case_linked_invoice.entity';
import { KgaraCaseSettlement } from '@/kgara-api-core/entities/kgara_case_settlement.entity';
import { KgaraGrossProfit } from '@/kgara-api-core/entities/kgara_gross_profit.entity';
import { ErpEntityAttributeValue } from '@/module-config/entities/erp_entity_attribute_value.entity';
import { ErpModuleAttributeDef } from '@/module-config/entities/erp_module_attribute_def.entity';
import { CaseGarage } from './entities/case-garage.entity';
import { CaseLineGarage } from './entities/case-line-garage.entity';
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
import { CaseExportJobsService } from './services/case-export-jobs.service';
import { CasesGarageExportController } from './controllers/cases-garage-export.controller';
import { LegacyCaseExportReader } from './legacy-source/legacy-case-export.reader';
import { LegacyCaseSync } from './legacy-source/legacy-case-sync.port';
import { CaseConfigCommandService } from './services/case-config-command.service';
import { CaseLinkedInvoiceCommandService } from './services/case-linked-invoice-command.service';
import { CaseConfigQueryService } from './services/case-config-query.service';
import { CaseDocumentsQueryService } from './services/case-documents-query.service';
import { CaseFinancialsQueryService } from './services/case-financials-query.service';
import { CasesGarageWorkshopController } from './controllers/cases-garage-workshop.controller';
import { CaseProgressLogCommandService } from './services/case-progress-log-command.service';
import { CaseWorkshopQueryService } from './services/case-workshop-query.service';
import { CaseWorkshopCandidatesService } from './services/case-workshop-candidates.service';
import { CaseWorkshopTrackService } from './services/case-workshop-track.service';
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
import { LegacyCaseReader } from './legacy-source/legacy-case.reader';
import { GrossProfitReportService } from './services/gross-profit-report.service';

/**
 * Vụ việc garage v2: CRUD trên `cases_garage` + `case_lines_garage` (xe nhập tay `NATIVE`) và bản chiếu
 * xe KGARA_SYNC từ V1 qua `CaseProjectorService` (sửa đè ở v2 bằng `overrides`, không ghi ngược KGara). Route `api/v2/cases-garage`, quyền `GARAGE`
 * (READ/CREATE/UPDATE/DELETE). Số liệu cấn trừ/hóa đơn liên kết/lãi gộp vẫn đọc từ `kgara_*` (cùng UUID).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ErpModuleCategory,
      ErpModuleAttributeDef,
      ErpEntityAttributeValue,
      KgaraGrossProfit,
      KgaraCaseSettlement,
      KgaraCaseLinkedInvoice,
      KgaraBranch,
      CaseGarage,
      CaseLineGarage,
      CaseProgressLogGarage,
    ]),
    GarageCustomersModule,
  ],
  // Controller ghi đứng trước để route tĩnh (`next-code`) không bị `GET :id` nuốt.
  controllers: [
    CasesGarageWorkshopController,
    CasesGarageCommandsController,
    CasesGarageFinancialsController,
    CasesGarageLinkedInvoicesController,
    CasesGarageConfigController,
    CasesGarageSyncController,
    CasesGarageExportController,
    CasesGarageController,
  ],
  providers: [
    LegacyCaseReader,
    LegacyCaseSync,
    CaseSyncService,
    LegacyCaseExportReader,
    CaseExportService,
    CaseExportJobsService,
    CaseListEnrichmentService,
    CaseListQueryService,
    CaseColumnOptionsService,
    CaseConfigCommandService,
    CaseLinkedInvoiceCommandService,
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
    CaseProgressQueryService,
    CaseProjectorService,
    { provide: GARAGE_CASE_PROJECTOR, useExisting: CaseProjectorService },
  ],
  exports: [
    CaseCommandService,
    CaseExportService,
    CaseListQueryService,
    CaseColumnOptionsService,
    CaseDetailQueryService,
    GrossProfitReportService,
    CaseServicesQueryService,
    CasesGarageService,
    CaseProjectorService,
    GARAGE_CASE_PROJECTOR,
  ],
})
export class CasesGarageModule {}
