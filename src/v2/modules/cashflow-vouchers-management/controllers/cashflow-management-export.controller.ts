import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { sendReadyExportFile } from '@/v2/core/engines/export-jobs';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  type CashflowManagementCaller,
  CashflowVouchersManagementFacade,
} from '../cashflow-vouchers-management.facade';
import { ExportCashflowManagementDto } from '../dto/query-cashflow-management.dto';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';

interface RequestWithUser {
  user?: { sub?: string };
}

const READ_ANY = [
  { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.READ },
  { resource: ErpResource.CASH_STATEMENTS, action: ErpAction.READ },
];

/**
 * Xuất Excel nền dòng tiền v2 (file 25 cột như V1). Tiến độ phát qua SSE `export/excel/progress/stream`,
 * processId `bank-statement-xlsx-export`.
 */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/cashflow-vouchers-management/export/excel')
export class CashflowManagementExportController {
  constructor(private readonly facade: CashflowVouchersManagementFacade) {}

  private caller(
    req: RequestWithUser,
    branchId?: string,
  ): CashflowManagementCaller {
    return { userId: req.user?.sub ?? '', branchId };
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Bắt đầu xuất Excel nền theo bộ lọc danh sách' })
  @Post('background')
  start(
    @Body() dto: ExportCashflowManagementDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.startExport(this.caller(req, branchId), dto);
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Lịch sử file xuất của user' })
  @Get('background/history')
  history(
    @Req() req: RequestWithUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.facade.exportHistory(
      this.caller(req),
      page ? Number(page) : undefined,
      pageSize ? Number(pageSize) : undefined,
    );
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Tải file đã xuất xong' })
  @Get('background/:jobId/download')
  download(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @Req() req: RequestWithUser,
    @Res() res: Response,
  ) {
    const caller = this.caller(req);
    sendReadyExportFile(
      {
        getReadyFile: (id, userId) =>
          this.facade.exportFile({ ...caller, userId }, id),
      },
      jobId,
      caller.userId,
      res,
    );
  }

  @RequireAnyPermissions(...READ_ANY)
  @Sse('progress/stream')
  progress(@Req() req: RequestWithUser) {
    return this.facade.exportProgress(this.caller(req));
  }
}
