import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  readGarageOrderPayments,
  type GarageOrderPaymentSummary,
} from '../helpers/garage-order-payment.helper';
import {
  readGarageOrderPostings,
  type GarageOrderPostingRow,
} from '../helpers/garage-order-postings.reader';

/** Thanh toán và bút toán theo từng bước của đơn mua Garage. Chỉ đọc. */
@ApiTags('procurement_orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/procurement-orders-garage')
export class GarageProcurementOrderPaymentsController {
  constructor(private readonly dataSource: DataSource) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_PROCUREMENT_ORDERS,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Tổng đơn, đã chi, còn phải trả và các phiếu chi của đơn mua',
  })
  @Get(':id/payments')
  payments(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<GarageOrderPaymentSummary> {
    return readGarageOrderPayments(this.dataSource.manager, id);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_PROCUREMENT_ORDERS,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary:
      'Bút toán theo từng bước của đơn mua: nhập kho, xác nhận nhận hàng, chi tiền',
  })
  @Get(':id/postings')
  postings(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<GarageOrderPostingRow[]> {
    return readGarageOrderPostings(this.dataSource.manager, id);
  }
}
