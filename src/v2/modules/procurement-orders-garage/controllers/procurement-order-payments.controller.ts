import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { GarageProcurementOrderResponseDto } from '../dto/garage-procurement-order-response.dto';
import { SetSupplierInvoiceDto } from '../dto/procurement-order.dto';
import { GarageProcurementOrdersService } from '../procurement-orders-garage.service';
import {
  readGarageOrderPayments,
  type GarageOrderPaymentSummary,
} from '../helpers/garage-order-payment.helper';
import {
  readGarageOrderPostings,
  type GarageOrderPostingRow,
} from '../helpers/garage-order-postings.reader';

/** Thanh toán, hóa đơn mua và bút toán theo từng bước của đơn mua Garage. */
@ApiTags('procurement_orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/procurement-orders-garage')
export class GarageProcurementOrderPaymentsController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly service: GarageProcurementOrdersService,
  ) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_PROCUREMENT_ORDERS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({
    summary: 'Gắn hoặc gỡ hóa đơn mua của đơn mua (mọi trạng thái)',
  })
  @Patch(':id/supplier-invoice')
  setSupplierInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetSupplierInvoiceDto,
    @Req() req: { user?: { sub?: string } },
  ): Promise<GarageProcurementOrderResponseDto> {
    return this.service.setSupplierInvoice(
      id,
      dto.supplierInvoiceId,
      req.user?.sub ?? '',
    );
  }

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
