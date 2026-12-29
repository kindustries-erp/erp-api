import { Module } from '@nestjs/common';

import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { CasesGarageModule } from '@/v2/modules/cases-garage/cases-garage.module';
import { StatementNettingGate } from '@/v2/modules/cashflow-garage/services/statement-netting.gate';
import { NetoffFlowFinanceModule } from '@/v2/modules/netoff-flow-finance/netoff-flow-finance.module';

import { GarageDebtTargetAdapter } from './adapters/garage-debt-target.adapter';
import { InvoiceSourceAdapter } from './adapters/invoice-source.adapter';
import { DebtInvoicesGarageController } from './controllers/debt-invoices-garage.controller';
import { DebtInvoicesCommandService } from './services/debt-invoices-command.service';
import { DebtInvoicesQueryService } from './services/debt-invoices-query.service';

/** Cấn hóa đơn vào từng khoản công nợ garage. Route `api/v2/debt-invoices-garage`. */
@Module({
  imports: [CasesGarageModule, NetoffFlowFinanceModule],
  controllers: [DebtInvoicesGarageController],
  providers: [
    FlowIdempotencyStore,
    InvoiceSourceAdapter,
    GarageDebtTargetAdapter,
    StatementNettingGate,
    DebtInvoicesCommandService,
    DebtInvoicesQueryService,
  ],
  exports: [DebtInvoicesCommandService, DebtInvoicesQueryService],
})
export class DebtInvoicesGarageModule {}
