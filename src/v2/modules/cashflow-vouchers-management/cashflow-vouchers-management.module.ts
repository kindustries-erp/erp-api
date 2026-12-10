import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CashflowVouchersManagementFacade } from './cashflow-vouchers-management.facade';
import { CashflowManagementReadController } from './controllers/cashflow-management-read.controller';
import { CashflowInvoiceLink } from './entities/cashflow-invoice-link.entity';
import { CashflowVoucherManagement } from './entities/cashflow-voucher-management.entity';
import { CashflowAnalyticsService } from './services/cashflow-analytics.service';
import { CashflowManagementDetailService } from './services/cashflow-management-detail.service';
import { CashflowManagementQueryService } from './services/cashflow-management-query.service';
import { CashflowSourceAccessService } from './services/cashflow-source-access.service';

/**
 * Dòng tiền v2 (sao kê NH + sổ quỹ) trên lõi `cashflow-vouchers-core`. Route `api/v2/cashflow-vouchers-management`,
 * quyền `BANK_STATEMENTS` / `CASH_STATEMENTS` theo nguồn. M2: phần đọc; lệnh ghi + ranh giới V1 (`legacy/`) ở M3.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([CashflowVoucherManagement, CashflowInvoiceLink]),
  ],
  controllers: [CashflowManagementReadController],
  providers: [
    CashflowManagementQueryService,
    CashflowManagementDetailService,
    CashflowAnalyticsService,
    CashflowSourceAccessService,
    CashflowVouchersManagementFacade,
  ],
  exports: [CashflowManagementQueryService, CashflowSourceAccessService],
})
export class CashflowVouchersManagementModule {}
