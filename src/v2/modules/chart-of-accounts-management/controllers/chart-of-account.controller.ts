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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { ChartOfAccountsManagementService } from '../chart-of-accounts-management.service';
import { GenerateChildAccountsDto } from '../dto/generate-child-accounts.dto';
import { CreateChartOfAccountDto } from '../dto/create-chart-of-account.dto';
import { QueryChartOfAccountDto } from '../dto/query-chart-of-account.dto';
import { UpdateChartOfAccountDto } from '../dto/update-chart-of-account.dto';

/** Màn hình nào chọn tài khoản cũng đọc được danh sách rút gọn, không cần quyền cấu hình kế toán. */
const OPTION_READERS = [
  ErpResource.ACCOUNTING_CONFIGS,
  ErpResource.INVOICES,
  ErpResource.BANK_STATEMENTS,
  ErpResource.CASH_STATEMENTS,
].map((resource) => ({ resource, action: ErpAction.READ }));

@ApiTags('api/v2/chart-of-accounts-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/chart-of-accounts-management')
export class ChartOfAccountController {
  constructor(private readonly service: ChartOfAccountsManagementService) {}

  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Danh sách ChartOfAccount (phân trang, tìm kiếm)' })
  @Get()
  findAll(@Query() query: QueryChartOfAccountDto) {
    return this.service.findAll(query);
  }

  // Đặt trước `:id` để `column-options` không bị hiểu thành id
  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Gợi ý giá trị của một cột, áp dụng bộ lọc các cột khác',
  })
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

  // Cũng đặt trước `:id`
  @RequireAnyPermissions(...OPTION_READERS)
  @ApiOperation({ summary: 'Toàn bộ tài khoản (rút gọn) cho ô chọn' })
  @Get('options')
  options(
    @Query('isActive') isActive?: string,
    @Query('postableOnly') postableOnly?: string,
  ) {
    return this.service.findOptions(isActive, postableOnly);
  }

  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Chi tiết ChartOfAccount' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.CREATE,
  })
  @ApiOperation({ summary: 'Tạo mới ChartOfAccount' })
  @Post()
  create(@Body() dto: CreateChartOfAccountDto) {
    return this.service.create(dto);
  }

  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Cập nhật ChartOfAccount' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateChartOfAccountDto,
  ) {
    return this.service.update(id, dto);
  }

  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({
    summary:
      'Sinh tài khoản con theo chi nhánh và hóa đơn cho tài khoản đã bật tách',
  })
  @Post(':id/generate-children')
  generateChildren(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GenerateChildAccountsDto,
  ) {
    return this.service.generateChildren(id, dto);
  }

  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.DELETE,
  })
  @ApiOperation({ summary: 'Xóa mềm ChartOfAccount' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
