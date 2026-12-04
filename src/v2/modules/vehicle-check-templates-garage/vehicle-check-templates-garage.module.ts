import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { VehicleCheckTemplateController } from './controllers/vehicle-check-template.controller';
import { VehicleCheckTemplateGarage } from './entities/vehicle-check-template.entity';
import { VehicleCheckTemplatesGarageService } from './vehicle-check-templates-garage.service';

/**
 * Setting phiếu tiếp nhận xe garage (`/api/v2/vehicle-check-templates-garage`, bảng `vehicle_check_templates_garage`).
 * Xuất service để module phiếu đọc cấu hình đang bật khi lập phiếu.
 */
@Module({
  imports: [TypeOrmModule.forFeature([VehicleCheckTemplateGarage])],
  controllers: [VehicleCheckTemplateController],
  providers: [VehicleCheckTemplatesGarageService],
  exports: [VehicleCheckTemplatesGarageService],
})
export class VehicleCheckTemplatesGarageModule {}
