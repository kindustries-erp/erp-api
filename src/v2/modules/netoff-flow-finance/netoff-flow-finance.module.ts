import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { BankTransactionsCoreModule } from '@/bank-transactions-core/bank-transactions-core.module';
import { ErpInvoicesCoreModule } from '@/erp-invoices-core/erp-invoices-core.module';
import { ManagementVoucherLinkAdapter } from '@/v2/modules/cashflow-links-flow-finance/adapters/management-voucher-link.adapter';
import { CashflowVouchersManagementModule } from '@/v2/modules/cashflow-vouchers-management/cashflow-vouchers-management.module';
import { FileAttachment } from '@/v2/modules/file-attachments-management/entities/file-attachment.entity';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { PostingFlowFinanceModule } from '@/v2/modules/posting-flow-finance/posting-flow-finance.module';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { CashflowNetoffSourceAdapter } from './adapters/cashflow-netoff-source.adapter';
import { InvoiceNetoffTargetAdapter } from './adapters/invoice-netoff-target.adapter';
import { NetoffLedgerAdapter } from './adapters/netoff-ledger.adapter';
import { NetoffController } from './controllers/netoff.controller';
import { ReconciliationController } from './controllers/reconciliation.controller';
import { NetoffAllocation } from './entities/netoff-allocation.entity';
import { ReconciliationBatch } from './entities/reconciliation-batch.entity';
import { ReconciliationFileOwnerPolicy } from './helpers/reconciliation-file-owner.policy';
import { LegacyNetoffBridgeAdapter } from './legacy/legacy-netoff-bridge.adapter';
import { NetoffFlowFinanceService } from './netoff-flow-finance.service';
import { NetoffReconciliationService } from './netoff-reconciliation.service';
import { NetoffAccessService } from './services/netoff-access.service';
import { NetoffAfterCommitService } from './services/netoff-after-commit.service';
import { NetoffFlowCommandService } from './services/netoff-flow-command.service';
import { NetoffFlowQueryService } from './services/netoff-flow-query.service';
import { NetoffPartnerService } from './services/netoff-partner.service';
import { NetoffTargetQueryService } from './services/netoff-target-query.service';
import { ReconciliationApplyService } from './services/reconciliation-apply.service';
import { ReconciliationDataService } from './services/reconciliation-data.service';
import { ReconciliationExportService } from './services/reconciliation-export.service';
import { ReconciliationFileService } from './services/reconciliation-file.service';
import { ReconciliationQueryService } from './services/reconciliation-query.service';
import { ReconciliationUploadService } from './services/reconciliation-upload.service';

/**
 * Cấn trừ dòng tiền V2 ↔ hóa đơn, kế thừa `netoff-flow-core`.
 * Route `api/v2/netoff-flow-finance` và `.../reconciliation` (file đối chiếu).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      NetoffAllocation,
      ReconciliationBatch,
      FileAttachment,
      UsersManagement,
    ]),
    FileAttachmentsModule,
    CashflowVouchersManagementModule,
    PostingFlowFinanceModule,
    ErpInvoicesCoreModule,
    BankTransactionsCoreModule,
  ],
  controllers: [NetoffController, ReconciliationController],
  providers: [
    NetoffFlowFinanceService,
    NetoffReconciliationService,
    NetoffAccessService,
    ReconciliationDataService,
    ReconciliationExportService,
    ReconciliationUploadService,
    ReconciliationApplyService,
    ReconciliationQueryService,
    ReconciliationFileService,
    ReconciliationFileOwnerPolicy,
    NetoffFlowCommandService,
    NetoffFlowQueryService,
    NetoffPartnerService,
    NetoffTargetQueryService,
    NetoffAfterCommitService,
    CashflowNetoffSourceAdapter,
    InvoiceNetoffTargetAdapter,
    NetoffLedgerAdapter,
    LegacyNetoffBridgeAdapter,
    ManagementVoucherLinkAdapter,
  ],
})
export class NetoffFlowFinanceModule {}
