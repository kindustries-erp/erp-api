import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { GarageCustomerController } from './controllers/garage-customer.controller';
import { GarageCustomer } from './entities/garage-customer.entity';
import { GarageCustomersService } from './garage-customers.service';
import { GarageCustomerCommandService } from './services/garage-customer-command.service';
import { GarageCustomerQueryService } from './services/garage-customer-query.service';
import { GarageCustomerResolverService } from './services/garage-customer-resolver.service';
import { GarageCustomerVehiclesService } from './services/garage-customer-vehicles.service';
import { GaragePartnerBridgeService } from './services/garage-partner-bridge.service';

/**
 * Khách garage (`/api/v2/garage-customers`, bảng `garage_customers`).
 * Xuất `GarageCustomerResolverService` để phiếu tiếp nhận và phiếu dịch vụ tìm/tạo khách theo SĐT khi lưu.
 */
@Module({
  imports: [TypeOrmModule.forFeature([GarageCustomer])],
  controllers: [GarageCustomerController],
  providers: [
    GarageCustomerQueryService,
    GarageCustomerCommandService,
    GarageCustomerResolverService,
    GarageCustomerVehiclesService,
    GarageCustomersService,
    GaragePartnerBridgeService,
  ],
  exports: [
    GarageCustomerResolverService,
    GarageCustomerQueryService,
    GaragePartnerBridgeService,
  ],
})
export class GarageCustomersModule {}
