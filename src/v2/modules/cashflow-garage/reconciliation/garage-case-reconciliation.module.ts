import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CasesGarageModule } from '@/v2/modules/cases-garage/cases-garage.module';
import { FileAttachment } from '@/v2/modules/file-attachments-management/entities/file-attachment.entity';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { CashflowGarageModule } from '../cashflow-garage.module';
import { ReconciliationBatchGarage } from './entities/reconciliation-batch-garage.entity';
import { GarageCaseReconciliationController } from './garage-case-reconciliation.controller';
import { GarageCaseReconciliationService } from './garage-case-reconciliation.service';
import { GarageReconFileOwnerPolicy } from './helpers/garage-recon-file-owner.policy';
import { GarageReconApplyService } from './services/garage-recon-apply.service';
import { GarageReconDataService } from './services/garage-recon-data.service';
import { GarageReconExportService } from './services/garage-recon-export.service';
import { GarageReconFileService } from './services/garage-recon-file.service';
import { GarageReconLinkApplyService } from './services/garage-recon-link-apply.service';
import { GarageReconPreviewService } from './services/garage-recon-preview.service';
import { GarageReconQueryService } from './services/garage-recon-query.service';

/**
 * Đối chiếu thu chi phiếu dịch vụ garage bằng file Excel.
 * Route `api/v2/cashflow-garage/reconciliation`; tạo phiếu qua luồng công nợ của `CashflowGarageModule`,
 * gắn hóa đơn qua `CaseLinkedInvoiceCommandService` của `CasesGarageModule`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ReconciliationBatchGarage,
      FileAttachment,
      UsersManagement,
    ]),
    FileAttachmentsModule,
    CashflowGarageModule,
    CasesGarageModule,
  ],
  controllers: [GarageCaseReconciliationController],
  providers: [
    GarageCaseReconciliationService,
    GarageReconFileOwnerPolicy,
    GarageReconDataService,
    GarageReconFileService,
    GarageReconExportService,
    GarageReconPreviewService,
    GarageReconApplyService,
    GarageReconLinkApplyService,
    GarageReconQueryService,
  ],
})
export class GarageCaseReconciliationModule {}
