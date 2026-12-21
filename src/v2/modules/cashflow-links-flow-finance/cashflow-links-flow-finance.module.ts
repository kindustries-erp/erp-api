import { Module } from '@nestjs/common';

import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { CashflowVouchersManagementModule } from '@/v2/modules/cashflow-vouchers-management/cashflow-vouchers-management.module';

import { CashflowInvoiceLinkStoreAdapter } from './adapters/cashflow-invoice-link-store.adapter';
import { FinanceInvoiceLinkAdapter } from './adapters/finance-invoice-link.adapter';
import { ManagementVoucherLinkAdapter } from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';
import { CashflowLinksFlowFinanceFacade } from './cashflow-links-flow-finance.facade';
import { CashflowLinksFlowFinanceController } from './controllers/cashflow-links-flow-finance.controller';
import { CashflowLinkSuggestionService } from './services/cashflow-link-suggestion.service';
import { CashflowLinksFlowFinanceService } from './services/cashflow-links-flow-finance.service';
import { InvoiceVoucherLinkQueryService } from './services/invoice-voucher-link-query.service';

/**
 * Orchestrator link dòng tiền V2 ↔ hóa đơn (link-only), kế thừa `cashflow-links-flow-core`.
 * Route `api/v2/cashflow-links-flow-finance`. Quyền theo nguồn lấy từ cashflow-vouchers-management.
 */
@Module({
  imports: [CashflowVouchersManagementModule],
  controllers: [CashflowLinksFlowFinanceController],
  providers: [
    CashflowLinksFlowFinanceFacade,
    CashflowLinksFlowFinanceService,
    FlowIdempotencyStore,
    CashflowLinkSuggestionService,
    InvoiceVoucherLinkQueryService,
    ManagementVoucherLinkAdapter,
    FinanceInvoiceLinkAdapter,
    CashflowInvoiceLinkStoreAdapter,
  ],
})
export class CashflowLinksFlowFinanceModule {}
