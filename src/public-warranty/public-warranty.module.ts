import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ErpVehicle } from '../erp-mfg-core/entities/erp_vehicle.entity';
import { ErpInventoryTrackingSerial } from '../inventory-core/entities/erp_inventory_tracking_serial.entity';
import { ErpSerialLifecycle } from '../inventory-core/entities/erp_serial_lifecycle.entity';
import { BusinessPartner } from '@/v2/core/data/business-partners';
import { PublicWarrantyController } from './public-warranty.controller';
import { PublicWarrantyService } from './public-warranty.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ErpVehicle,
      ErpInventoryTrackingSerial,
      ErpSerialLifecycle,
      BusinessPartner,
    ]),
  ],
  controllers: [PublicWarrantyController],
  providers: [PublicWarrantyService],
})
export class PublicWarrantyModule {}
