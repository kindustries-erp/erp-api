import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BusinessPartner } from './entities/business-partner.entity';
import { BusinessPartnersCoreService } from './services/business-partners-core.service';
import { BusinessPartnerCommandService } from './services/business-partner-command.service';
import { BusinessPartnerQueryService } from './services/business-partner-query.service';
import { BusinessPartnerInvoiceSyncService } from './services/business-partner-invoice-sync.service';
import { BusinessPartnerOptionsService } from './services/business-partner-options.service';

/**
 * Module lõi của họ Business Partners V2.
 * Cung cấp TypeORM repository và các service nền tảng (Query, Command, Sync, Options, Core Facade)
 * cho toàn bộ hệ thống ERP (sales-orders, purchase-orders, bank-transactions, v.v.).
 * Không chứa REST Controller; HTTP presentation layer nằm ở module `business-partners-management`.
 */
@Module({
  imports: [TypeOrmModule.forFeature([BusinessPartner])],
  providers: [
    BusinessPartnersCoreService,
    BusinessPartnerQueryService,
    BusinessPartnerCommandService,
    BusinessPartnerInvoiceSyncService,
    BusinessPartnerOptionsService,
  ],
  exports: [
    TypeOrmModule,
    BusinessPartnersCoreService,
    BusinessPartnerQueryService,
    BusinessPartnerCommandService,
    BusinessPartnerInvoiceSyncService,
    BusinessPartnerOptionsService,
  ],
})
export class BusinessPartnersCoreModule {}
