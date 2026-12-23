import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SinvoiceConfig } from '@/sinvoice/entities/sinvoice-config.entity';
import { CompanyProfileManagement } from '@/v2/modules/company-profile-management/entities/company-profile-management.entity';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';
import { EinvoiceDraftsFinanceController } from './controllers/einvoice-drafts-finance.controller';
import { EinvoiceDraftFinance } from './entities/einvoice-draft-finance.entity';
import { EinvoiceDraftActionsService } from './services/einvoice-draft-actions.service';
import { EinvoiceDraftsFinanceService } from './services/einvoice-drafts-finance.service';
import { EinvoiceDraftsQueryService } from './services/einvoice-drafts-query.service';

/** Hóa đơn nháp Viettel SInvoice dùng chung: bảng `einvoice_drafts_finance`, tài khoản, quy trình nháp. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      EinvoiceDraftFinance,
      FinanceInvoice,
      SinvoiceConfig,
      CompanyProfileManagement,
    ]),
  ],
  controllers: [EinvoiceDraftsFinanceController],
  providers: [
    EinvoiceDraftsFinanceService,
    EinvoiceDraftsQueryService,
    EinvoiceDraftActionsService,
  ],
  exports: [EinvoiceDraftsFinanceService],
})
export class EinvoiceDraftsFinanceModule {}
