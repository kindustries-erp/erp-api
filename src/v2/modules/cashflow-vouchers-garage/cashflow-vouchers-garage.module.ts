import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management';
import { CashflowVoucherAttachmentsController } from './controllers/cashflow-voucher-attachments.controller';
import { CashflowVouchersGarageExportController } from './controllers/cashflow-vouchers-garage-export.controller';
import { CashflowVouchersGarageController } from './controllers/cashflow-vouchers-garage.controller';
import { CashflowPartnerGarage } from './entities/cashflow-partner-garage.entity';
import { CashflowVoucherCaseSplitGarage } from './entities/cashflow-voucher-case-split-garage.entity';
import { CashflowVoucherGarage } from './entities/cashflow-voucher-garage.entity';
import { CashflowVoucherFileOwnerPolicy } from './helpers/cashflow-voucher-file-owner.policy';
import { CashflowPartnerGarageService } from './services/cashflow-partner-garage.service';
import { GarageVoucherCaseSplitService } from './services/garage-voucher-case-split.service';
import { CashflowVoucherGarageAllocationService } from './services/cashflow-voucher-garage-allocation.service';
import { CashflowVoucherGarageCommandService } from './services/cashflow-voucher-garage-command.service';
import { CashflowVoucherGarageExportService } from './services/cashflow-voucher-garage-export.service';
import { CashflowVoucherGarageInsightService } from './services/cashflow-voucher-garage-insight.service';
import { CashflowVoucherGarageQueryService } from './services/cashflow-voucher-garage-query.service';
import { GarageVoucherCodeService } from './services/garage-voucher-code.service';

/**
 * Phiếu thu chi garage v2: đọc (list, gợi ý đối tượng `partners`, column-options, dashboard, duplicate-check, chi tiết, phân bổ của phiếu, xuất Excel nền) và
 * lệnh ghi dòng phiếu cho orchestrator `debts-flow-garage`. Route `api/v2/cashflow-vouchers-garage`,
 * quyền `GARAGE_CASHFLOW`. Đăng ký vào `app.module.ts` ở task 2.6.1.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CashflowVoucherGarage,
      CashflowPartnerGarage,
      CashflowVoucherCaseSplitGarage,
    ]),
    FileAttachmentsModule,
  ],
  controllers: [
    CashflowVouchersGarageExportController,
    CashflowVouchersGarageController,
    CashflowVoucherAttachmentsController,
  ],
  providers: [
    GarageVoucherCodeService,
    CashflowVoucherGarageCommandService,
    CashflowVoucherGarageQueryService,
    CashflowVoucherGarageInsightService,
    CashflowVoucherGarageAllocationService,
    CashflowVoucherGarageExportService,
    CashflowPartnerGarageService,
    CashflowVoucherFileOwnerPolicy,
    GarageVoucherCaseSplitService,
  ],
  exports: [
    CashflowVoucherGarageCommandService,
    CashflowVoucherGarageQueryService,
    CashflowPartnerGarageService,
    GarageVoucherCaseSplitService,
  ],
})
export class CashflowVouchersGarageModule {}
