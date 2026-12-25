import { Module } from '@nestjs/common';

import { PostingRulesFinanceModule } from '@/v2/modules/posting-rules-finance/posting-rules-finance.module';

import { InvoiceDebtsFinanceController } from './controllers/invoice-debts-finance.controller';
import { InvoiceDebtsQueryService } from './services/invoice-debts-query.service';
import { PendingInvoiceBalanceService } from './services/pending-invoice-balance.service';

/** Công nợ theo đối tác tính từ hóa đơn V2 (`api/v2/invoice-debts`). Chỉ đọc. */
@Module({
  imports: [PostingRulesFinanceModule],
  controllers: [InvoiceDebtsFinanceController],
  providers: [InvoiceDebtsQueryService, PendingInvoiceBalanceService],
})
export class InvoiceDebtsFinanceModule {}
