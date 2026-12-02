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
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';
import { ErpBranchId } from '@/v2/core/branches-core';
import { AuditLog } from '@/v2/core/audit-core/decorators/audit-log.decorator';
import {
  exportProgressStream,
  sendReadyExportFile,
} from '@/v2/core/export-jobs-core';
import { ExportPeriodReportDto } from '../dto/period-report-export.dto';
import { PeriodReportJobsService } from '../services/period-report-jobs.service';

const READ = { resource: ErpResource.GARAGE, action: ErpAction.READ };

interface AuthedRequest {
  user?: { sub?: string };
}

/**
 * Xuất Excel báo cáo kỳ Garage V2 (tab Tổng quan), chạy nền, theo chi nhánh ERP. Đường dẫn khớp
 * `createExportJobApi` của web: gốc `export/period/background`, luồng tiến độ `export/period/progress`.
 */
@ApiTags('cases-dashboard-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-dashboard-garage/export/period')
export class CasesDashboardGarageExportController {
  constructor(private readonly jobs: PeriodReportJobsService) {}

  private userId(req: AuthedRequest): string {
    const id = req.user?.sub;
    if (!id) throw new BadRequestException('Thiếu người dùng đăng nhập.');
    return id;
  }

  @RequirePermissions(READ)
  @AuditLog({
    module: 'cases-dashboard-garage',
    actionType: 'EXPORT_EXCEL',
    entityType: 'GARAGE_PERIOD_REPORT',
  })
  @ApiOperation({ summary: 'Bắt đầu job xuất báo cáo kỳ' })
  @Post('background')
  start(
    @Body() dto: ExportPeriodReportDto,
    @ErpBranchId() branchId: string | undefined,
    @Request() req: AuthedRequest,
  ) {
    return this.jobs.start(branchId, dto, this.userId(req));
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Lịch sử job xuất báo cáo kỳ của người dùng' })
  @Get('background/history')
  history(
    @Request() req: AuthedRequest,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.jobs.runner.listHistoryForUser(
      this.userId(req),
      page ? Number(page) : undefined,
      pageSize ? Number(pageSize) : undefined,
    );
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Tải file báo cáo kỳ đã xuất' })
  @Get('background/:jobId/download')
  download(
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Request() req: AuthedRequest,
    @Res() res: Response,
  ) {
    sendReadyExportFile(this.jobs.runner, jobId, this.userId(req), res);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Luồng tiến độ (SSE)' })
  @Sse('progress')
  progress(@Request() req: AuthedRequest) {
    return exportProgressStream(this.jobs.runner, this.userId(req));
  }
}
