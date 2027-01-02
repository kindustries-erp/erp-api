import { ColumnOptionsResponseDto } from '@/common/dto/column-options-response.dto';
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
import { InvoiceListResponseDto } from '../dto/invoice-list-response.dto';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import {
  BranchScoped,
  BranchScopeRestricted,
} from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { AuditLog } from '@/v2/core/platform/audit';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { FinanceInvoicesService } from '../invoices-finance.service';
import { CreateInvoiceDto } from '../dto/create-invoice.dto';
import {
  ColumnOptionsInvoiceQueryDto,
  QueryInvoiceDto,
} from '../dto/query-finance-invoice.dto';
import { UpdateInvoiceDto } from '../dto/update-invoice.dto';
import {
  BulkSetBranchDto,
  BulkSetCategoryDto,
  BulkSetNotesDto,
} from '../dto/bulk-invoice.dto';

/** JWT payload đưa vào `req.user` bởi JwtStrategy (`sub` = id người dùng). */
interface RequestWithUser {
  user?: { sub?: string };
}

@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: danh sách/thống kê lọc theo header, route `:id` kiểm chi nhánh của hóa đơn.
@BranchScoped({ record: { table: 'finance_invoices' } })
@Controller('api/v2/invoices')
export class FinanceInvoiceController {
  constructor(private readonly service: FinanceInvoicesService) {}

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'List invoices (paginated, searchable)' })
  @ApiOkResponse({ type: InvoiceListResponseDto })
  @Get()
  findAll(
    @Query() query: QueryInvoiceDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.service.findAll(query, branchId);
  }

  // Đặt trước `:id` để `column-options` không bị hiểu thành id
  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Distinct values of one column, filtered by the other columns',
  })
  @ApiOkResponse({ type: ColumnOptionsResponseDto })
  @Get('column-options')
  columnOptions(
    @Query() query: ColumnOptionsInvoiceQueryDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.service.findColumnOptions(
      query.column,
      query.search,
      Math.max(1, query.page ?? 1),
      Math.max(1, Math.min(200, query.pageSize ?? 20)),
      query.filters,
      branchId,
    );
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Mục đích hóa đơn kèm tài khoản theo quy tắc hạch toán',
  })
  @Get('purposes')
  purposes() {
    return this.service.findPurposes();
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary:
      'Số liệu chip tab hóa đơn tháng hiện tại theo khung V2StatsResponse',
  })
  @Get('stats')
  getStats(@CurrentBranchId() branchId: string | undefined) {
    return this.service.getStats(branchId);
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Get one invoice' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.CREATE,
  })
  @ApiOperation({ summary: 'Create an invoice' })
  @AuditLog({ actionType: 'INVOICE_CREATE', entityType: 'INVOICE' })
  @Post()
  create(
    @Body() dto: CreateInvoiceDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @BranchScopeRestricted() strictBranch: boolean,
  ) {
    // Quyền giới hạn chi nhánh mà không chọn chi nhánh: gán chi nhánh được phép.
    if (strictBranch && branchId && !dto.branchIds?.length && !dto.branchId) {
      dto.branchIds = [branchId];
    }
    return this.service.create(dto, req.user?.sub);
  }

  // Đặt trước `:id` để `bulk-set-*` không bị hiểu thành id
  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({
    summary: 'Set the branches of many invoices (POSTED ones are skipped)',
  })
  @AuditLog({ actionType: 'INVOICE_BULK_SET_BRANCH', entityType: 'INVOICE' })
  @BranchScoped({ record: { table: 'finance_invoices', bodyIdsKey: 'ids' } })
  @Patch('bulk-set-branch')
  bulkSetBranch(@Body() dto: BulkSetBranchDto) {
    return this.service.bulkSetBranch(dto.ids, dto.branchIds);
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Set the category of many invoices' })
  @AuditLog({ actionType: 'INVOICE_BULK_SET_CATEGORY', entityType: 'INVOICE' })
  @BranchScoped({ record: { table: 'finance_invoices', bodyIdsKey: 'ids' } })
  @Patch('bulk-set-category')
  bulkSetCategory(@Body() dto: BulkSetCategoryDto) {
    return this.service.bulkSetCategory(dto.ids, dto.categoryId);
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Set the notes of many invoices' })
  @AuditLog({ actionType: 'INVOICE_BULK_SET_NOTES', entityType: 'INVOICE' })
  @BranchScoped({ record: { table: 'finance_invoices', bodyIdsKey: 'ids' } })
  @Patch('bulk-set-notes')
  bulkSetNotes(@Body() dto: BulkSetNotesDto) {
    return this.service.bulkSetNotes(dto.ids, dto.notes ?? null);
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Update an invoice' })
  @AuditLog({ actionType: 'INVOICE_UPDATE', entityType: 'INVOICE' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInvoiceDto,
  ) {
    return this.service.update(id, dto);
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.DELETE,
  })
  @ApiOperation({ summary: 'Soft-delete a draft invoice' })
  @AuditLog({ actionType: 'INVOICE_DELETE', entityType: 'INVOICE' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}

export { FinanceInvoiceController as InvoiceController };
