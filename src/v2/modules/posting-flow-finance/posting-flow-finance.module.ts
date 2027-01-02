import { Module } from '@nestjs/common';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { JournalEntriesFinanceModule } from '@/v2/modules/journal-entries-finance/journal-entries-finance.module';
import { PostingRulesFinanceModule } from '@/v2/modules/posting-rules-finance/posting-rules-finance.module';
import { CashflowPostingSourceAdapter } from './adapters/cashflow-posting-source.adapter';
import { InvoicePostingSourceAdapter } from './adapters/invoice-posting-source.adapter';
import { AssetDepreciationPostingAdapter } from './adapters/stock/asset-depreciation-posting.adapter';
import { AssetMovementPostingAdapter } from './adapters/stock/asset-movement-posting.adapter';
import { AssetReceiptPostingAdapter } from './adapters/stock/asset-receipt-posting.adapter';
import { GarageOrderPaymentPostingAdapter } from './adapters/stock/garage-order-payment-posting.adapter';
import { GoodsReceiptPostingAdapter } from './adapters/stock/goods-receipt-posting.adapter';
import { PayrollRunPostingAdapter } from './adapters/stock/payroll-run-posting.adapter';
import { ProcurementAcceptancePostingAdapter } from './adapters/stock/procurement-acceptance-posting.adapter';
import { ReceiptNoInvoicePostingAdapter } from './adapters/stock/receipt-no-invoice-posting.adapter';
import { ServiceCasePostingAdapter } from './adapters/stock/service-case-posting.adapter';
import { StockIssuePostingAdapter } from './adapters/stock/stock-issue-posting.adapter';
import { StockTransferPostingAdapter } from './adapters/stock/stock-transfer-posting.adapter';
import {
  StockAdjustmentPostingAdapter,
  StockReceiptPostingAdapter,
} from './adapters/stock/stock-voucher-posting.adapters';
import { StockPostingSourceAdapter } from './adapters/stock-posting-source.adapter';
import { PostingFlowController } from './controllers/posting-flow.controller';
import { PostingFlowService } from './services/posting-flow.service';

/** Điều phối hạch toán: chứng từ → quy tắc → nhật ký chờ duyệt. Không sở hữu bảng. */
@Module({
  imports: [JournalEntriesFinanceModule, PostingRulesFinanceModule],
  controllers: [PostingFlowController],
  providers: [
    FlowIdempotencyStore,
    PostingFlowService,
    InvoicePostingSourceAdapter,
    CashflowPostingSourceAdapter,
    StockPostingSourceAdapter,
    StockIssuePostingAdapter,
    GoodsReceiptPostingAdapter,
    StockReceiptPostingAdapter,
    StockAdjustmentPostingAdapter,
    ServiceCasePostingAdapter,
    ProcurementAcceptancePostingAdapter,
    GarageOrderPaymentPostingAdapter,
    StockTransferPostingAdapter,
    ReceiptNoInvoicePostingAdapter,
    AssetReceiptPostingAdapter,
    AssetDepreciationPostingAdapter,
    AssetMovementPostingAdapter,
    PayrollRunPostingAdapter,
  ],
  exports: [
    CashflowPostingSourceAdapter,
    InvoicePostingSourceAdapter,
    PostingFlowService,
  ],
})
export class PostingFlowFinanceModule {}
