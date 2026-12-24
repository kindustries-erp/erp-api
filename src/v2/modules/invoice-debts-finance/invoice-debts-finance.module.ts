import { Module } from '@nestjs/common';

import { InvoiceDebtsFinanceController } from './controllers/invoice-debts-finance.controller';
import { InvoiceDebtsQueryService } from './services/invoice-debts-query.service';

/** Công nợ theo đối tác tính từ hóa đơn V2 (`api/v2/invoice-debts`). Chỉ đọc. */
@Module({
  controllers: [InvoiceDebtsFinanceController],
  providers: [InvoiceDebtsQueryService],
})
export class InvoiceDebtsFinanceModule {}
