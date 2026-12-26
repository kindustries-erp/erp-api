import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ReasonDto } from '@/v2/core/engines/approval/reason.dto';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  AcceptServicesDto,
  ReceiveGoodsDto,
  SetSupplierInvoiceDto,
} from '../dto/procurement-order.dto';
import { ProcurementOrdersService } from '../procurement-orders-erp.service';

interface RequestWithUser {
  user?: { sub?: string };
}

const can = (action: ErpAction) => ({
  resource: ErpResource.PROCUREMENT_ORDERS,
  action,
});

/** Nhận hàng và hóa đơn của đơn mua chung. */
@ApiTags('procurement_orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Mọi route có `:id`: guard kiểm chi nhánh của đơn.
@BranchScoped({ record: { table: 'proc_orders_erp' } })
@Controller('api/v2/procurement-orders-erp')
export class ProcurementOrderReceiptsController {
  constructor(private readonly service: ProcurementOrdersService) {}

  @RequirePermissions(can(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Xác nhận đã nhận tài sản hoặc nghiệm thu dịch vụ' })
  @Post(':id/acceptances')
  accept(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AcceptServicesDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.acceptServices(id, dto, req.user?.sub ?? '');
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Hủy lần xác nhận đã nhận, bắt buộc lý do' })
  @Post(':id/acceptances/:acceptanceId/void')
  voidAcceptance(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('acceptanceId', ParseUUIDPipe) acceptanceId: string,
    @Body() dto: ReasonDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.voidAcceptance(
      id,
      acceptanceId,
      req.user?.sub ?? '',
      dto.reason,
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Gắn hoặc gỡ hóa đơn mua của đơn (mọi trạng thái)' })
  @Patch(':id/supplier-invoice')
  setSupplierInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetSupplierInvoiceDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.setSupplierInvoice(
      id,
      dto.supplierInvoiceId,
      req.user?.sub ?? '',
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Nhận hàng GOODS đã phát hành' })
  @Post(':id/receipts')
  receive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceiveGoodsDto,
  ) {
    return this.service.receiveGoods(id, dto);
  }
}
