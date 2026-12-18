import { Controller, Get, Param, Query, UseGuards, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags, ApiProduces } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CoreRbacGuard } from '../auth/guards/core-rbac.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { ErpResource, ErpAction } from '@/v2/core/platform/rbac';
import { InvoiceDashboardService } from './invoice-dashboard.service';

@ApiTags('erp_invoices_dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('erp-invoices/dashboard')
export class InvoiceDashboardController {
  constructor(private readonly service: InvoiceDashboardService) {}

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @Get('stats')
  @ApiQuery({ name: 'date_from', required: false })
  @ApiQuery({ name: 'date_to', required: false })
  @ApiQuery({ name: 'branch_id', required: false })
  getDashboardStats(
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
    @Query('branch_id') branchId?: string,
  ) {
    return this.service.getDashboardStats(dateFrom, dateTo, branchId);
  }

  @RequirePermissions({
    resource: ErpResource.INVOICE_DEBTS,
    action: ErpAction.READ,
  })
  @Get('debts-analytics')
  @ApiQuery({ name: 'date_from', required: false })
  @ApiQuery({ name: 'date_to', required: false })
  @ApiQuery({ name: 'branch_id', required: false })
  getDebtsAnalytics(
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
    @Query('branch_id') branchId?: string,
  ) {
    return this.service.getDebtsAnalytics(dateFrom, dateTo, branchId);
  }

  @RequirePermissions({
    resource: ErpResource.INVOICE_DEBTS,
    action: ErpAction.READ,
  })
  @Get('time-horizons/:horizon/invoices')
  @ApiQuery({ name: 'date_from', required: false })
  @ApiQuery({ name: 'date_to', required: false })
  @ApiQuery({ name: 'branch_id', required: false })
  @ApiQuery({ name: 'direction', required: false, enum: ['ALL', 'IN', 'OUT'] })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  @ApiQuery({ name: 'sortBy', required: false })
  @ApiQuery({ name: 'sortOrder', required: false, enum: ['ASC', 'DESC'] })
  @ApiQuery({ name: 'column_search', required: false })
  @ApiQuery({ name: 'column_filters', required: false })
  getTimeHorizonInvoices(
    @Param('horizon') horizon: string,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
    @Query('branch_id') branchId?: string,
    @Query('direction') direction?: 'ALL' | 'IN' | 'OUT',
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: 'ASC' | 'DESC',
    @Query('column_search') columnSearch?: string,
    @Query('column_filters') columnFilters?: string,
  ) {
    return this.service.getTimeHorizonInvoices(horizon, {
      dateFrom,
      dateTo,
      branchId,
      direction,
      search,
      page: page ? parseInt(page, 10) : 1,
      pageSize: pageSize ? parseInt(pageSize, 10) : 20,
      sortBy,
      sortOrder,
      columnSearch,
      columnFilters,
    });
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @Get('partners')
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'date_from', required: false })
  @ApiQuery({ name: 'date_to', required: false })
  @ApiQuery({ name: 'branch_id', required: false })
  @ApiQuery({ name: 'sortBy', required: false })
  @ApiQuery({ name: 'sortOrder', required: false })
  @ApiQuery({ name: 'column_search', required: false })
  @ApiQuery({ name: 'column_filters', required: false })
  getDashboardPartners(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('search') search?: string,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
    @Query('branch_id') branchId?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: 'ASC' | 'DESC',
    @Query('column_search') columnSearch?: string,
    @Query('column_filters') columnFilters?: string,
  ) {
    return this.service.getDashboardPartners(
      page ? parseInt(page, 10) : 1,
      pageSize ? parseInt(pageSize, 10) : 20,
      search,
      dateFrom,
      dateTo,
      branchId,
      sortBy,
      sortOrder,
      columnSearch,
      columnFilters,
    );
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @Get('partners/:taxCode/stats')
  @ApiQuery({ name: 'date_from', required: false })
  @ApiQuery({ name: 'date_to', required: false })
  getPartnerStats(
    @Param('taxCode') taxCode: string,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
  ) {
    return this.service.getPartnerStats(taxCode, dateFrom, dateTo);
  }

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.READ,
  })
  @Get('export')
  @ApiProduces(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  @ApiQuery({ name: 'date_from', required: false })
  @ApiQuery({ name: 'date_to', required: false })
  @ApiQuery({ name: 'branch_id', required: false })
  async exportExcel(
    @Res() res: Response,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
    @Query('branch_id') branchId?: string,
  ) {
    const buffer = await this.service.exportExcel(dateFrom, dateTo, branchId);
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition':
        'attachment; filename="Invoice_Dashboard_Report.xlsx"',
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }
}
