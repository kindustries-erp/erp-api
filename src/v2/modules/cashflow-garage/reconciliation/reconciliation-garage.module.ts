import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CasesGarageModule } from '@/v2/modules/cases-garage/cases-garage.module';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { CashflowGarageModule } from '../cashflow-garage.module';
import { ReconciliationBatchGarage } from './entities/reconciliation-batch-garage.entity';
import { ReconciliationGarageController } from './reconciliation-garage.controller';
import { ReconciliationGarageService } from './reconciliation-garage.service';
import { ReconciliationGarageFileOwnerPolicy } from './helpers/reconciliation-garage-file-owner.policy';
import { ReconciliationGarageApplyService } from './services/reconciliation-garage-apply.service';
import { ReconciliationGarageBatchService } from './services/reconciliation-garage-batch.service';
import { ReconciliationGarageDataService } from './services/reconciliation-garage-data.service';
import { ReconciliationGarageExportService } from './services/reconciliation-garage-export.service';
import { ReconciliationGarageFileService } from './services/reconciliation-garage-file.service';
import { ReconciliationGarageLinkApplyService } from './services/reconciliation-garage-link-apply.service';
import { ReconciliationGaragePreviewService } from './services/reconciliation-garage-preview.service';
import { ReconciliationGarageQueryService } from './services/reconciliation-garage-query.service';

/**
 * Đối chiếu thu chi phiếu dịch vụ garage bằng file Excel.
 * Route `api/v2/cashflow-garage/reconciliation`; tạo phiếu qua luồng công nợ của `CashflowGarageModule`,
 * gắn hóa đơn qua `CaseLinkedInvoiceCommandService` của `CasesGarageModule`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ReconciliationBatchGarage, UsersManagement]),
    FileAttachmentsModule,
    CashflowGarageModule,
    CasesGarageModule,
  ],
  controllers: [ReconciliationGarageController],
  providers: [
    ReconciliationGarageService,
    ReconciliationGarageFileOwnerPolicy,
    ReconciliationGarageDataService,
    ReconciliationGarageFileService,
    ReconciliationGarageExportService,
    ReconciliationGaragePreviewService,
    ReconciliationGarageApplyService,
    ReconciliationGarageBatchService,
    ReconciliationGarageLinkApplyService,
    ReconciliationGarageQueryService,
  ],
})
export class ReconciliationGarageModule {}
