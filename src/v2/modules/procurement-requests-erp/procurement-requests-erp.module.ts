import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalManagementModule } from '@/v2/modules/approval-management/approval-management.module';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';
import { ProcurementRequest } from './entities/procurement-request.entity';
import { ProcurementRequestLine } from './entities/procurement-request-line.entity';
import { ProcurementRequestController } from './controllers/procurement-request.controller';
import { ProcurementRequestsService } from './procurement-requests-erp.service';
import { ProcurementRequestCommandService } from './services/procurement-request-command.service';
import { ProcurementRequestQueryService } from './services/procurement-request-query.service';
import { ProcurementRequestOrderingService } from './services/procurement-request-ordering.service';

/** Module đề nghị mua thường (bảng proc_requests_erp). Lõi nằm ở src/v2/core/procurement-requests. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProcurementRequest,
      ProcurementRequestLine,
      UsersManagement,
    ]),
    ApprovalManagementModule,
  ],
  controllers: [ProcurementRequestController],
  providers: [
    ProcurementRequestCommandService,
    ProcurementRequestQueryService,
    ProcurementRequestsService,
    ProcurementRequestOrderingService,
  ],
  exports: [ProcurementRequestQueryService, ProcurementRequestOrderingService],
})
export class ProcurementRequestsModule {}
