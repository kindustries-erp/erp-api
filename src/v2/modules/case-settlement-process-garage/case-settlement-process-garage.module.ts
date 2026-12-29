import { Module } from '@nestjs/common';

import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { CasesGarageModule } from '@/v2/modules/cases-garage/cases-garage.module';
import { CashflowGarageModule } from '@/v2/modules/cashflow-garage/cashflow-garage.module';
import { STATEMENT_NETTING } from '@/v2/modules/cashflow-garage/ports/statement-netting.port';
import { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';
import { DebtInvoicesGarageModule } from '@/v2/modules/debt-invoices-garage/debt-invoices-garage.module';
import { NetoffFlowFinanceModule } from '@/v2/modules/netoff-flow-finance/netoff-flow-finance.module';

import { CaseSettlementController } from './controllers/case-settlement.controller';
import { CaseReleaseService } from './services/case-release.service';
import { CaseSettleService } from './services/case-settle.service';
import { CaseSettlementAccessService } from './services/case-settlement-access.service';
import { CaseSettlementEventsService } from './services/case-settlement-events.service';
import { CaseSettlementQueryService } from './services/case-settlement-query.service';
import { SettlementLockService } from './services/settlement-lock.service';
import { StatementNettingService } from './services/statement-netting.service';

/**
 * Orchestrator thanh toán theo khoản của phiếu dịch vụ garage: ghép thu chi, sao kê, hóa đơn và cấn trừ đang có
 * vào một transaction. Không có bảng riêng. Route `api/v2/case-settlement-process-garage`.
 */
@Module({
  imports: [
    CasesGarageModule,
    CashflowGarageModule,
    DebtInvoicesGarageModule,
    NetoffFlowFinanceModule,
  ],
  controllers: [CaseSettlementController],
  providers: [
    FlowIdempotencyStore,
    CashflowSourceAccessService,
    SettlementLockService,
    CaseSettlementAccessService,
    CaseSettlementEventsService,
    CaseSettlementQueryService,
    StatementNettingService,
    { provide: STATEMENT_NETTING, useExisting: StatementNettingService },
    CaseSettleService,
    CaseReleaseService,
  ],
})
export class CaseSettlementProcessGarageModule {}
