import { Module } from '@nestjs/common';

import { CompanyProfileManagementModule } from '@/v2/modules/company-profile-management/company-profile-management.module';
import { JournalEntriesFinanceModule } from '@/v2/modules/journal-entries-finance/journal-entries-finance.module';
import { FinancialStatementsController } from './controllers/financial-statements.controller';
import { FinancialStatementsFinanceFacade } from './financial-statements-finance.facade';
import { FinancialStatementsService } from './services/financial-statements.service';

/** Báo cáo tài chính V2 trên bút toán V2; chế độ kế toán mặc định lấy từ hồ sơ công ty. */
@Module({
  imports: [CompanyProfileManagementModule, JournalEntriesFinanceModule],
  controllers: [FinancialStatementsController],
  providers: [FinancialStatementsService, FinancialStatementsFinanceFacade],
  exports: [FinancialStatementsFinanceFacade],
})
export class FinancialStatementsFinanceModule {}
