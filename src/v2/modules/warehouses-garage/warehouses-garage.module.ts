import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GarageWarehouseController } from './controllers/garage-warehouse.controller';
import { GarageWarehouse } from './entities/garage-warehouse.entity';
import { GarageWarehouseService } from './services/garage-warehouse.service';

/** Danh mục kho garage. Module khác tra kho qua `helpers/garage-warehouse-lookup.helper`, không cần inject. */
@Module({
  imports: [TypeOrmModule.forFeature([GarageWarehouse])],
  controllers: [GarageWarehouseController],
  providers: [GarageWarehouseService],
  exports: [GarageWarehouseService],
})
export class WarehousesGarageModule {}
