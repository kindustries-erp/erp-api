import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Request,
  Res,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import {
  exportProgressStream,
  sendReadyExportFile,
} from '@/v2/core/engines/export-jobs';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { QueryCashflowVoucherGarageDto } from '../dto/query-cashflow-voucher-garage.dto';
import { CashflowVoucherGarageExportService } from '../services/cashflow-voucher-garage-export.service';

const READ = { resource: ErpResource.GARAGE_CASHFLOW, action: ErpAction.READ };

interface AuthedRequest {
  user?: { sub?: string };
}

/**
 * Xuất Excel nền bảng kê thu chi garage V2. Đường dẫn khớp `createExportJobApi` của web:
 * gốc `export/excel/background`, luồng tiến độ `export/excel/progress`.
 */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/vouchers/export/excel')
export class CashflowVouchersGarageExportController {
  constructor(private readonly exporter: CashflowVoucherGarageExportService) {}

  private userId(req: AuthedRequest): string {
    const id = req.user?.sub;
    if (!id) throw new BadRequestException('Thiếu người dùng đăng nhập.');
    return id;
  }

  @RequirePermissions(READ)
  @AuditLog({
    module: 'cashflow-garage',
    actionType: 'EXPORT_EXCEL',
    entityType: 'CASHFLOW_VOUCHER_GARAGE',
  })
  @ApiOperation({ summary: 'Bắt đầu job xuất Excel bảng kê thu chi' })
  @Post('background')
  start(
    @Body() dto: QueryCashflowVoucherGarageDto,
    @CurrentBranchId() branchId: string | undefined,
    @Request() req: AuthedRequest,
  ) {
    return this.exporter.start(branchId, dto, this.userId(req));
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Lịch sử job xuất của người dùng' })
  @Get('background/history')
  history(
    @Request() req: AuthedRequest,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.exporter.runner.listHistoryForUser(
      this.userId(req),
      page ? Number(page) : undefined,
      pageSize ? Number(pageSize) : undefined,
    );
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Tải file đã xuất' })
  @Get('background/:jobId/download')
  download(
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Request() req: AuthedRequest,
    @Res() res: Response,
  ) {
    sendReadyExportFile(this.exporter.runner, jobId, this.userId(req), res);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Luồng tiến độ (SSE)' })
  @Sse('progress')
  progress(@Request() req: AuthedRequest) {
    return exportProgressStream(this.exporter.runner, this.userId(req));
  }
}
