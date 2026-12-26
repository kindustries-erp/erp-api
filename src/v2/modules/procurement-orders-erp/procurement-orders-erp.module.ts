import { Module } from '@nestjs/common';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import { ErpResource } from '@/v2/core/platform/rbac';
import { createApprovalConfigController } from '@/v2/modules/approval-management/controllers/approval-config.controller';
import { ProcurementOrderFlowService } from './services/procurement-order-flow.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalManagementModule } from '@/v2/modules/approval-management/approval-management.module';
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity';
import { ProcurementRequestsModule } from '@/v2/modules/procurement-requests-erp/procurement-requests-erp.module';
import { ProcurementOrder } from './entities/procurement-order.entity';
import { ProcurementOrderLine } from './entities/procurement-order-line.entity';
import { ProcurementOrderAcceptance } from './entities/procurement-order-acceptance.entity';
import { ProcurementOrderController } from './controllers/procurement-order.controller';
import { ProcurementOrderReceiptsController } from './controllers/procurement-order-receipts.controller';
import { ProcurementOrdersService } from './procurement-orders-erp.service';
import { ProcurementOrderCommandService } from './services/procurement-order-command.service';
import { ProcurementOrderFulfilmentService } from './services/procurement-order-fulfilment.service';
import { ProcurementOrderQueryService } from './services/procurement-order-query.service';
import {
  PROCUREMENT_REQUEST_LINK,
  ProcurementRequestLinkAdapter,
} from './services/procurement-request-link.adapter';

const ProcurementOrderApprovalConfigController = createApprovalConfigController(
  {
    path: 'api/v2/approval-config/procurement-orders',
    docType: 'PROCUREMENT_ORDER',
    resource: ErpResource.PROCUREMENT_ORDERS,
    tag: 'procurement_orders',
    branchScoped: true,
  },
);

/** Module đơn mua chung (bảng proc_orders_erp). Lõi nằm ở src/v2/core/procurement-orders. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProcurementOrder,
      ProcurementOrderLine,
      ProcurementOrderAcceptance,
      UsersManagement,
    ]),
    ApprovalManagementModule,
    ProcurementRequestsModule,
  ],
  controllers: [
    ProcurementOrderReceiptsController,
    ProcurementOrderController,
    ProcurementOrderApprovalConfigController,
  ],
  providers: [
    ProcurementRequestLinkAdapter,
    {
      provide: PROCUREMENT_REQUEST_LINK,
      useExisting: ProcurementRequestLinkAdapter,
    },
    ProcurementOrderCommandService,
    ProcurementOrderFlowService,
    FlowIdempotencyStore,
    ProcurementOrderFulfilmentService,
    ProcurementOrderQueryService,
    ProcurementOrdersService,
  ],
  exports: [ProcurementOrdersService],
})
export class ProcurementOrdersModule {}
