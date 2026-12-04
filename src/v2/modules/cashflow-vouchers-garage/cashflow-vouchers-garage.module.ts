import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CashflowVouchersGarageExportController } from './controllers/cashflow-vouchers-garage-export.controller';
import { CashflowVouchersGarageController } from './controllers/cashflow-vouchers-garage.controller';
import { CashflowVoucherGarage } from './entities/cashflow-voucher-garage.entity';
import { CashflowVoucherGarageAllocationService } from './services/cashflow-voucher-garage-allocation.service';
import { CashflowVoucherGarageCommandService } from './services/cashflow-voucher-garage-command.service';
import { CashflowVoucherGarageExportService } from './services/cashflow-voucher-garage-export.service';
import { CashflowVoucherGarageInsightService } from './services/cashflow-voucher-garage-insight.service';
import { CashflowVoucherGarageQueryService } from './services/cashflow-voucher-garage-query.service';
import { GarageVoucherCodeService } from './services/garage-voucher-code.service';

/**
 * Phiếu thu chi garage v2: đọc (list, column-options, dashboard, duplicate-check, chi tiết, phân bổ của phiếu, xuất Excel nền) và
 * lệnh ghi dòng phiếu cho orchestrator `debts-flow-garage`. Route `api/v2/cashflow-vouchers-garage`,
 * quyền `GARAGE_CASHFLOW`. Đăng ký vào `app.module.ts` ở task 2.6.1.
 */
@Module({
  imports: [TypeOrmModule.forFeature([CashflowVoucherGarage])],
  controllers: [
    CashflowVouchersGarageExportController,
    CashflowVouchersGarageController,
  ],
  providers: [
    GarageVoucherCodeService,
    CashflowVoucherGarageCommandService,
    CashflowVoucherGarageQueryService,
    CashflowVoucherGarageInsightService,
    CashflowVoucherGarageAllocationService,
    CashflowVoucherGarageExportService,
  ],
  exports: [
    CashflowVoucherGarageCommandService,
    CashflowVoucherGarageQueryService,
  ],
})
export class CashflowVouchersGarageModule {}
