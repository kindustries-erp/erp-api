import { ApiOkResponse } from '@nestjs/swagger';
import { ColumnOptionsResponseDto } from '@/common/dto/column-options-response.dto';
import { BusinessPartnerListResponseDto } from '@/v2/core/data/business-partners/dto/business-partner-list-response.dto';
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
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  BusinessPartnerLinkResponseDto,
  CreateBusinessPartnerDto,
  CreateBusinessPartnerLinkDto,
  QueryBusinessPartnerDto,
  QueryBusinessPartnerOptionsDto,
  SyncBusinessPartnersFromInvoicesDto,
  UpdateBusinessPartnerDto,
} from '@/v2/core/data/business-partners';
import { BusinessPartnersManagementService } from '../business-partners-management.service';

type AuthRequest = { user?: { sub?: string } };

@ApiTags('business-partners')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// `api/v2/...` là route chính. `business-partners` (nhận prefix `api/v1`) giữ cho web V1 đang gọi.
@Controller('api/v2/business-partners')
export class BusinessPartnerController {
  constructor(private readonly service: BusinessPartnersManagementService) {}

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Danh sách BusinessPartner (phân trang, tìm kiếm)',
  })
  @ApiOkResponse({ type: BusinessPartnerListResponseDto })
  @Get()
  findAll(@Query() query: QueryBusinessPartnerDto) {
    return this.service.findAll(query);
  }

  // Đặt trước `:id` để `column-options` không bị hiểu thành id
  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary: 'Gợi ý giá trị của một cột, áp dụng bộ lọc các cột khác',
  })
  @ApiOkResponse({ type: ColumnOptionsResponseDto })
  @Get('column-options')
  columnOptions(
    @Query('column') column: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('filters') filters?: string,
    @Query('partnerType') partnerType?: string,
  ) {
    return this.service.findColumnOptions(
      column,
      search,
      Math.max(1, parseInt(page, 10) || 1),
      Math.max(1, Math.min(200, parseInt(pageSize, 10) || 20)),
      filters,
      partnerType,
    );
  }

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Mã đối tác kế tiếp theo loại (NCC-, KH-, DT-)' })
  @Get('next-code')
  getNextCode(@Query('partnerType') partnerType?: string) {
    return this.service.getNextCode(partnerType);
  }

  // Dùng chung cho màn sao kê (chọn Đối tượng), nên chỉ cần một trong các quyền này
  @RequireAnyPermissions(
    { resource: ErpResource.BUSINESS_PARTNERS, action: ErpAction.READ },
    { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.READ },
    { resource: ErpResource.CASH_STATEMENTS, action: ErpAction.READ },
  )
  @ApiOperation({
    summary:
      'Danh sách chọn đối tượng: đối tác trong danh mục và người mua/bán từ hóa đơn',
  })
  @Get('options')
  listOptions(@Query() query: QueryBusinessPartnerOptionsDto) {
    return this.service.listOptions(query);
  }

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.CREATE,
  })
  @ApiOperation({
    summary:
      'Đồng bộ đối tác từ hóa đơn (mỗi MST một đối tác, dryRun để xem trước)',
  })
  @Post('sync-from-invoices')
  syncFromInvoices(@Body() dto: SyncBusinessPartnersFromInvoicesDto) {
    return this.service.syncFromInvoices(dto.dryRun ?? false);
  }

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.READ,
  })
  @ApiOperation({
    summary:
      'Liên kết của một đối tác (cùng một đối tượng hoặc có liên quan), không gộp bản ghi',
  })
  @ApiOkResponse({ type: [BusinessPartnerLinkResponseDto] })
  @Get(':id/links')
  listLinks(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.listLinks(id);
  }

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Liên kết đối tác này với một đối tác khác' })
  @Post(':id/links')
  createLink(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateBusinessPartnerLinkDto,
    @Req() req: AuthRequest,
  ) {
    return this.service.createLink(id, dto, req.user?.sub ?? null);
  }

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Gỡ một liên kết (xóa mềm, liên kết lại được)' })
  @Delete(':id/links/:linkId')
  removeLink(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.service.removeLink(id, linkId);
  }

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Chi tiết BusinessPartner' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.CREATE,
  })
  @ApiOperation({ summary: 'Tạo mới BusinessPartner' })
  @Post()
  create(@Body() dto: CreateBusinessPartnerDto) {
    return this.service.create(dto);
  }

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Cập nhật BusinessPartner' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBusinessPartnerDto,
  ) {
    return this.service.update(id, dto);
  }

  @RequirePermissions({
    resource: ErpResource.BUSINESS_PARTNERS,
    action: ErpAction.DELETE,
  })
  @ApiOperation({ summary: 'Xóa mềm BusinessPartner' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
