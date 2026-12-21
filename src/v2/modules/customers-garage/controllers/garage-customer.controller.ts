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
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import {
  RequireAnyPermissions,
  RequirePermissions,
} from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ColumnOptionsResponseDto } from '@/common/dto/column-options-response.dto';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CreateGarageCustomerDto,
  LookupGarageCustomerDto,
  QueryGarageCustomerDto,
  SuggestGarageCustomerDto,
  UpdateGarageCustomerDto,
} from '../dto/garage-customer.dto';
import { GarageCustomersService } from '../garage-customers.service';

interface ActorRequest {
  user?: { sub?: string };
}

const perm = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_CUSTOMERS,
  action,
});
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_CUSTOMERS',
    actionType,
    entityType: 'GARAGE_CUSTOMER',
  });
const actorOf = (req: ActorRequest) => req.user?.sub ?? undefined;
/**
 * Gợi ý và tra SĐT chạy ngay trên form phiếu, nên nhận quyền đọc khách garage
 * hoặc quyền tạo/sửa phiếu tiếp nhận, phiếu dịch vụ (người lập phiếu chưa chắc có quyền màn hình khách).
 */
const lookupPerms = [
  perm(ErpAction.READ),
  { resource: ErpResource.GARAGE_VEHICLE_RECEPTIONS, action: ErpAction.CREATE },
  { resource: ErpResource.GARAGE_VEHICLE_RECEPTIONS, action: ErpAction.UPDATE },
  { resource: ErpResource.GARAGE, action: ErpAction.CREATE },
  { resource: ErpResource.GARAGE, action: ErpAction.UPDATE },
];

/** Khách garage (`garage_customers`). Route tĩnh khai báo trước `:id`. */
@ApiTags('customers-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/customers-garage')
export class GarageCustomerController {
  constructor(private readonly service: GarageCustomersService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách khách garage (lọc, sắp, phân trang)' })
  @Get()
  findAll(@Query() query: QueryGarageCustomerDto) {
    return this.service.findAll(query);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Gợi ý giá trị của một cột' })
  @ApiOkResponse({ type: ColumnOptionsResponseDto })
  @Get('column-options')
  columnOptions(
    @Query('column') column: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('filters') filters?: string,
  ) {
    return this.service.findColumnOptions(
      column,
      search,
      Math.max(1, parseInt(page, 10) || 1),
      Math.max(1, Math.min(200, parseInt(pageSize, 10) || 20)),
      filters,
    );
  }

  @RequireAnyPermissions(...lookupPerms)
  @ApiOperation({ summary: 'Gợi ý khách theo phần SĐT hoặc tên (form phiếu)' })
  @Get('suggest')
  suggest(@Query() query: SuggestGarageCustomerDto) {
    return this.service.suggest(query.q, query.limit, query.customerType);
  }

  @RequireAnyPermissions(...lookupPerms)
  @ApiOperation({ summary: 'Tra khách theo đúng SĐT; không có trả null' })
  @Get('lookup')
  lookup(@Query() query: LookupGarageCustomerDto) {
    return this.service.lookup(query.phone);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Chi tiết khách' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'Xe của khách (gom từ phiếu tiếp nhận và phiếu dịch vụ)',
  })
  @Get(':id/vehicles')
  findVehicles(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findVehicles(id);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @audit('CREATE')
  @ApiOperation({ summary: 'Thêm khách' })
  @Post()
  create(@Body() dto: CreateGarageCustomerDto, @Req() req: ActorRequest) {
    return this.service.create(dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPDATE')
  @ApiOperation({ summary: 'Sửa khách' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGarageCustomerDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.update(id, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.DELETE))
  @audit('DELETE')
  @ApiOperation({ summary: 'Xóa mềm khách' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: ActorRequest) {
    return this.service.remove(id, actorOf(req));
  }
}
