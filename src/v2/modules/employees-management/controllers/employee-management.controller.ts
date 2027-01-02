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
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import {
  buildAuditContext,
  type UserRequest,
} from '@/v2/modules/users-management/helpers/audit-context';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import {
  BranchScoped,
  BranchScopeRestricted,
  StrictBranchId,
} from '@/auth/decorators/branch-scoped.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { ColumnOptionsResponseDto } from '@/common/dto/column-options-response.dto';
import {
  CreateEmployeeManagementDto,
  EmployeeManagementListResponseDto,
  QueryEmployeeManagementDto,
  UpdateEmployeeManagementDto,
  UpdateEmployeeStatusDto,
} from '../dto';
import { getEmployeeCatalog } from '../helpers/employee-org.catalog';
import { EmployeesManagementService } from '../employees-management.service';

@ApiTags('employees')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: danh sách và gợi ý cột lọc theo chi nhánh, route `:id` kiểm chi nhánh của nhân viên.
@BranchScoped({ record: { table: 'employees_management' } })
@Controller('api/v2/employees')
export class EmployeeManagementController {
  constructor(private readonly service: EmployeesManagementService) {}

  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Danh sách nhân viên (phân trang, lọc, tìm kiếm)' })
  @ApiOkResponse({ type: EmployeeManagementListResponseDto })
  @BranchScoped({ queryParam: 'branchId' })
  @Get()
  findAll(
    @Query() query: QueryEmployeeManagementDto,
    @StrictBranchId() onlyBranchId?: string,
  ) {
    // Trang đang khóa chi nhánh (header) thì danh sách cũng lọc, kể cả khi client quên gửi `branchId`.
    return this.service.findAll(
      onlyBranchId && !query.branchId
        ? { ...query, branchId: onlyBranchId }
        : query,
    );
  }

  // Đặt trước `:id` để `column-options`, `catalog` và `next-code` không bị hiểu thành id
  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Gợi ý giá trị của một cột' })
  @ApiOkResponse({ type: ColumnOptionsResponseDto })
  @Get('column-options')
  columnOptions(
    @Query('column') column: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('filters') filters?: string,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.service.findColumnOptions(
      column,
      search,
      Math.max(1, parseInt(page, 10) || 1),
      Math.max(1, Math.min(200, parseInt(pageSize, 10) || 20)),
      filters,
      branchId,
    );
  }

  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Danh mục phòng ban và hình thức làm việc (cố định trong code)',
  })
  @Get('catalog')
  getCatalog() {
    return getEmployeeCatalog();
  }

  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Mã nhân viên kế tiếp (NV-001...)' })
  @Get('next-code')
  getNextCode() {
    return this.service.getNextCode();
  }

  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Chi tiết nhân viên (CCCD được che)' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  // CCCD đầy đủ là dữ liệu nhạy cảm: chỉ người có quyền cập nhật mới xem được
  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'CCCD đầy đủ của nhân viên (cần quyền cập nhật)' })
  @Get(':id/national-id')
  getNationalId(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getNationalId(id);
  }

  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.CREATE,
  })
  @ApiOperation({ summary: 'Tạo nhân viên' })
  @Post()
  create(
    @Body() dto: CreateEmployeeManagementDto,
    @CurrentBranchId() branchId: string | undefined,
    @BranchScopeRestricted() strictBranch: boolean,
  ) {
    // Quyền giới hạn chi nhánh mà không chọn chi nhánh: gán chi nhánh được phép.
    if (strictBranch && branchId && !dto.branchIds?.length) {
      dto.branchIds = [branchId];
    }
    return this.service.create(dto);
  }

  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Cập nhật nhân viên' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeManagementDto,
    @Req() request: UserRequest,
  ) {
    return this.service.update(id, dto, buildAuditContext(request));
  }

  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({
    summary:
      'Đổi trạng thái ACTIVE/INACTIVE; INACTIVE khóa tài khoản liên kết và thu hồi phiên đăng nhập',
  })
  @Post(':id/status')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeStatusDto,
    @Req() request: UserRequest,
  ) {
    return this.service.updateStatus(id, dto, buildAuditContext(request));
  }

  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.DELETE,
  })
  @ApiOperation({
    summary: 'Xóa mềm nhân viên (chặn khi còn liên kết tài khoản)',
  })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
