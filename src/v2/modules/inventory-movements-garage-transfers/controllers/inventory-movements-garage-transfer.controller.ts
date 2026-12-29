import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { QueryStockVoucherDto } from '@/v2/core/flows/inventory-movements';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CreateInventoryMovementsGarageTransferDto,
  UpdateInventoryMovementsGarageTransferDto,
} from '../dto/inventory-movements-garage-transfer.dto';
import { InventoryMovementsGarageTransfersService } from '../inventory-movements-garage-transfers.service';

interface RequestWithUser {
  user?: { sub?: string; roles?: string[] };
}

function actorOf(req: RequestWithUser): { id: string; roles: string[] } {
  return { id: req.user?.sub ?? '', roles: req.user?.roles ?? [] };
}

@ApiTags('inventory-movements-garage-transfers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/inventory-movements-garage-transfers')
export class InventoryMovementsGarageTransferController {
  constructor(
    private readonly service: InventoryMovementsGarageTransfersService,
  ) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Danh sách phiếu điều chuyển kho Garage' })
  @Get()
  list(@Query() query: QueryStockVoucherDto) {
    return this.service.list(query);
  }

  // Đường dẫn tĩnh đặt trước `:id` để không bị hiểu nhầm là UUID.
  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Số phiếu kế tiếp trong ngày' })
  @Get('next-no')
  async nextNo(@Query('voucherDate') voucherDate?: string) {
    return { nextNo: await this.service.nextVoucherNo(voucherDate) };
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Chi tiết phiếu điều chuyển kho Garage' })
  @Get(':id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.service.findOne(id) };
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    action: ErpAction.CREATE,
  })
  @ApiOperation({ summary: 'Tạo phiếu điều chuyển kho Garage (nháp)' })
  @Post()
  create(
    @Body() dto: CreateInventoryMovementsGarageTransferDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.create(actorOf(req), dto);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Sửa phiếu nháp' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInventoryMovementsGarageTransferDto,
  ) {
    return this.service.update(id, dto);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Gửi hàng sang chi nhánh khác' })
  @Post(':id/send')
  send(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.service.send(id, actorOf(req));
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({
    summary:
      'Ghi sổ phiếu trong chi nhánh, hoặc xác nhận đã nhận hàng của phiếu khác chi nhánh',
  })
  @Post(':id/post')
  post(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.service.post(id, actorOf(req));
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({
    summary: 'Hủy phiếu đã gửi hoặc đã ghi sổ: trả hàng về kho gửi',
  })
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { reason?: string },
    @Req() req: RequestWithUser,
  ) {
    return this.service.cancel(id, actorOf(req), body?.reason ?? null);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_STOCK_TRANSFERS,
    action: ErpAction.DELETE,
  })
  @ApiOperation({ summary: 'Xóa mềm phiếu nháp' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
