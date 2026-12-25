import { Module } from '@nestjs/common';
import { BusinessPartnersCoreModule } from '@/v2/core/data/business-partners';
import { GarageCustomersModule } from '@/v2/modules/customers-garage';
import { BusinessPartnerController } from './controllers/business-partner.controller';
import { BusinessPartnersManagementService } from './business-partners-management.service';

/**
 * Module HTTP presentation cho Business Partners.
 * Đăng ký Controller REST và Facade Service, import BusinessPartnersCoreModule.
 */
@Module({
  imports: [BusinessPartnersCoreModule, GarageCustomersModule],
  controllers: [BusinessPartnerController],
  providers: [BusinessPartnersManagementService],
  exports: [BusinessPartnersManagementService, BusinessPartnersCoreModule],
})
export class BusinessPartnersManagementModule {}
