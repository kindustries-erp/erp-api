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
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import {
  exportProgressStream,
  sendReadyExportFile,
} from '@/v2/core/engines/export-jobs';
import { ExportCasesDto } from '../dto/case-export.dto';
import { CaseExportJobsService } from '../services/case-export-jobs.service';

const READ = { resource: ErpResource.GARAGE, action: ErpAction.READ };

interface AuthedRequest {
  user?: { sub?: string };
}

/**
 * Xuất Excel nền vụ việc garage (cùng quyền với màn V1). Đường dẫn khớp `createExportJobApi` của web:
 * gốc `export/excel/background`, luồng tiến độ `export/excel/progress`.
 */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage/export/excel')
export class CasesGarageExportController {
  constructor(private readonly jobs: CaseExportJobsService) {}

  private userId(req: AuthedRequest): string {
    const id = req.user?.sub;
    if (!id) throw new BadRequestException('Thiếu người dùng đăng nhập.');
    return id;
  }

  @RequirePermissions(READ)
  @AuditLog({
    module: 'cases-garage',
    actionType: 'EXPORT_EXCEL',
    entityType: 'GARAGE_CASE',
  })
  @ApiOperation({ summary: 'Bắt đầu job xuất Excel vụ việc' })
  @Post('background')
  start(
    @Body() dto: ExportCasesDto,
    @CurrentBranchId() branchId: string | undefined,
    @Request() req: AuthedRequest,
  ) {
    return this.jobs.start(branchId, dto, this.userId(req));
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Lịch sử job xuất của người dùng' })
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
  @ApiOperation({ summary: 'Tải file đã xuất' })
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
