import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { ManagementVoucherLinkAdapter } from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';
import { CashflowVouchersManagementModule } from '@/v2/modules/cashflow-vouchers-management/cashflow-vouchers-management.module';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';

import { CashflowNetoffSourceAdapter } from './adapters/cashflow-netoff-source.adapter';
import { InvoiceNetoffTargetAdapter } from './adapters/invoice-netoff-target.adapter';
import { NetoffLedgerAdapter } from './adapters/netoff-ledger.adapter';
import { NetoffController } from './controllers/netoff.controller';
import { ReconciliationFinanceController } from './controllers/reconciliation-finance.controller';
import { NetoffAllocation } from './entities/netoff-allocation.entity';
import { ReconciliationBatchFinance } from './entities/reconciliation-batch-finance.entity';
import { ReconciliationFinanceFileOwnerPolicy } from './helpers/reconciliation-finance-file-owner.policy';
import { NetoffFlowFinanceService } from './netoff-flow-finance.service';
import { ReconciliationFinanceService } from './reconciliation-finance.service';
import { NetoffAccessService } from './services/netoff-access.service';
import { NetoffInvoiceBranchService } from './services/netoff-invoice-branch.service';
import { NetoffAfterCommitService } from './services/netoff-after-commit.service';
import { NetoffFlowCommandService } from './services/netoff-flow-command.service';
import { NetoffFlowQueryService } from './services/netoff-flow-query.service';
import { NetoffPartnerService } from './services/netoff-partner.service';
import { NetoffTargetQueryService } from './services/netoff-target-query.service';
import { ReconciliationFinanceApplyService } from './services/reconciliation-finance-apply.service';
import { ReconciliationFinanceBatchService } from './services/reconciliation-finance-batch.service';
import { ReconciliationFinanceDataService } from './services/reconciliation-finance-data.service';
import { ReconciliationFinanceExportService } from './services/reconciliation-finance-export.service';
import { ReconciliationFinanceFileService } from './services/reconciliation-finance-file.service';
import { ReconciliationFinanceQueryService } from './services/reconciliation-finance-query.service';
import { ReconciliationFinanceUploadService } from './services/reconciliation-finance-upload.service';

/**
 * Cấn trừ dòng tiền V2 ↔ hóa đơn, kế thừa `netoff-flow-core`.
 * Route `api/v2/netoff-flow-finance` và `.../reconciliation` (file đối chiếu).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      NetoffAllocation,
      ReconciliationBatchFinance,
      UsersManagement,
    ]),
    FileAttachmentsModule,
    CashflowVouchersManagementModule,
  ],
  controllers: [NetoffController, ReconciliationFinanceController],
  providers: [
    NetoffFlowFinanceService,
    ReconciliationFinanceService,
    NetoffAccessService,
    ReconciliationFinanceDataService,
    ReconciliationFinanceExportService,
    ReconciliationFinanceUploadService,
    ReconciliationFinanceApplyService,
    ReconciliationFinanceBatchService,
    ReconciliationFinanceQueryService,
    ReconciliationFinanceFileService,
    ReconciliationFinanceFileOwnerPolicy,
    FlowIdempotencyStore,
    NetoffFlowCommandService,
    NetoffFlowQueryService,
    NetoffPartnerService,
    NetoffTargetQueryService,
    NetoffAfterCommitService,
    NetoffInvoiceBranchService,
    CashflowNetoffSourceAdapter,
    InvoiceNetoffTargetAdapter,
    NetoffLedgerAdapter,
    ManagementVoucherLinkAdapter,
  ],
  // Sổ và lệnh cấn trừ dùng chung: module khác cấn qua đây, không tự ghi bảng.
  exports: [
    NetoffLedgerAdapter,
    NetoffFlowCommandService,
    NetoffAfterCommitService,
    NetoffAccessService,
  ],
})
export class NetoffFlowFinanceModule {}
