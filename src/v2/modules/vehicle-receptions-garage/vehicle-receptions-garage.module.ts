import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CasesGarageModule } from '@/v2/modules/cases-garage/cases-garage.module';
import { CustomerCareGarageModule } from '@/v2/modules/customer-care-garage/customer-care-garage.module';
import { GarageCustomersModule } from '@/v2/modules/garage-customers/garage-customers.module';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { VehicleCheckTemplatesGarageModule } from '@/v2/modules/vehicle-check-templates-garage/vehicle-check-templates-garage.module';
import { VehicleReceptionPhotosController } from './controllers/vehicle-reception-photos.controller';
import { VehicleReceptionController } from './controllers/vehicle-reception.controller';
import { VehicleReceptionCheckGarage } from './entities/vehicle-reception-check.entity';
import { VehicleReceptionPhotoGarage } from './entities/vehicle-reception-photo.entity';
import { VehicleReceptionGarage } from './entities/vehicle-reception.entity';
import { VehicleReceptionFileOwnerPolicy } from './helpers/vehicle-reception-file-owner.policy';
import { VehicleReceptionCommandService } from './services/vehicle-reception-command.service';
import { VehicleReceptionPhotoService } from './services/vehicle-reception-photo.service';
import { VehicleReceptionQueryService } from './services/vehicle-reception-query.service';
import { VehicleReceptionCaseService } from './services/vehicle-reception-case.service';
import { VehicleReceptionWorkflowService } from './services/vehicle-reception-workflow.service';
import { VehicleReceptionsGarageService } from './vehicle-receptions-garage.service';

/**
 * Phiếu tiếp nhận và bàn giao xe garage (`/api/v2/vehicle-receptions-garage`):
 * bảng `vehicle_receptions_garage`, `vehicle_reception_checks_garage`, `vehicle_reception_photos_garage`.
 * Đọc cấu hình từ `VehicleCheckTemplatesGarageModule`, lưu ảnh qua `FileAttachmentsModule`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      VehicleReceptionGarage,
      VehicleReceptionCheckGarage,
      VehicleReceptionPhotoGarage,
    ]),
    VehicleCheckTemplatesGarageModule,
    FileAttachmentsModule,
    GarageCustomersModule,
    CasesGarageModule,
    CustomerCareGarageModule,
  ],
  controllers: [VehicleReceptionController, VehicleReceptionPhotosController],
  providers: [
    VehicleReceptionQueryService,
    VehicleReceptionCommandService,
    VehicleReceptionWorkflowService,
    VehicleReceptionCaseService,
    VehicleReceptionPhotoService,
    VehicleReceptionFileOwnerPolicy,
    VehicleReceptionsGarageService,
  ],
  exports: [VehicleReceptionsGarageService],
})
export class VehicleReceptionsGarageModule {}
