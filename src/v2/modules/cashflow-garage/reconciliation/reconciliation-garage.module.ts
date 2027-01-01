import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CasesGarageModule } from '@/v2/modules/cases-garage/cases-garage.module';
import { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';
import { DebtInvoicesGarageModule } from '@/v2/modules/debt-invoices-garage/debt-invoices-garage.module';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { CashflowGarageModule } from '../cashflow-garage.module';
import { ReconciliationBatchGarage } from './entities/reconciliation-batch-garage.entity';
import { ReconciliationGarageController } from './reconciliation-garage.controller';
import { ReconciliationGarageWebController } from './reconciliation-garage-web.controller';
import { ReconciliationGarageService } from './reconciliation-garage.service';
import { ReconciliationGarageFileOwnerPolicy } from './helpers/reconciliation-garage-file-owner.policy';
import { ReconciliationGarageAccessService } from './services/reconciliation-garage-access.service';
import { ReconciliationGarageApplyService } from './services/reconciliation-garage-apply.service';
import { ReconciliationGarageBatchService } from './services/reconciliation-garage-batch.service';
import { ReconciliationGarageDataService } from './services/reconciliation-garage-data.service';
import { ReconciliationGarageCollectService } from './services/reconciliation-garage-collect.service';
import { ReconciliationGarageFileService } from './services/reconciliation-garage-file.service';
import { ReconciliationGarageLinkApplyService } from './services/reconciliation-garage-link-apply.service';
import { ReconciliationGarageLinkDetachService } from './services/reconciliation-garage-link-detach.service';
import { ReconciliationGaragePreviewService } from './services/reconciliation-garage-preview.service';
import { ReconciliationGarageSourcesService } from './services/reconciliation-garage-sources.service';
import { ReconciliationGarageWebService } from './services/reconciliation-garage-web.service';
import { ReconciliationGarageWorkPreviewService } from './services/reconciliation-garage-work-preview.service';
import { ReconciliationGarageQueryService } from './services/reconciliation-garage-query.service';

/**
 * Đối soát thu chi, hóa đơn phiếu dịch vụ garage trên web; lô file Excel cũ vẫn tải lại và hoàn tác được.
 * Route `api/v2/cashflow-garage/reconciliation`; tạo phiếu qua luồng công nợ của `CashflowGarageModule`,
 * gắn hóa đơn qua `CaseLinkedInvoiceCommandService` của `CasesGarageModule`, cấn hóa đơn vào khoản nợ qua
 * `DebtInvoicesCommandService` của `DebtInvoicesGarageModule`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ReconciliationBatchGarage, UsersManagement]),
    FileAttachmentsModule,
    CashflowGarageModule,
    CasesGarageModule,
    DebtInvoicesGarageModule,
  ],
  controllers: [
    ReconciliationGarageWebController,
    ReconciliationGarageController,
  ],
  providers: [
    ReconciliationGarageService,
    ReconciliationGarageFileOwnerPolicy,
    ReconciliationGarageDataService,
    ReconciliationGarageFileService,
    ReconciliationGarageCollectService,
    ReconciliationGaragePreviewService,
    ReconciliationGarageApplyService,
    ReconciliationGarageBatchService,
    ReconciliationGarageLinkApplyService,
    ReconciliationGarageLinkDetachService,
    ReconciliationGarageQueryService,
    ReconciliationGarageSourcesService,
    ReconciliationGarageAccessService,
    ReconciliationGarageWorkPreviewService,
    ReconciliationGarageWebService,
    CashflowSourceAccessService,
  ],
})
export class ReconciliationGarageModule {}
