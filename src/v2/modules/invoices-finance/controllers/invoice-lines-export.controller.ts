import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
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
import {
  exportProgressStream,
  sendReadyExportFile,
} from '@/v2/core/engines/export-jobs';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { QueryInvoiceLinesDto } from '../dto/query-invoice-lines.dto';
import { InvoiceLinesExportJobsService } from '../services/invoice-lines-export-jobs.service';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';

const READ_INVOICE = { resource: ErpResource.INVOICES, action: ErpAction.READ };

interface AuthedRequest {
  user?: { sub?: string };
}

const userIdOf = (req: AuthedRequest): string => {
  const id = req.user?.sub;
  if (!id) throw new BadRequestException('Thiếu người dùng đăng nhập.');
  return id;
};

/** Xuất Excel nền bảng kê HHDV; body là query của bảng theo dòng. */
@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/invoices/lines/export')
export class InvoiceLinesExportController {
  constructor(private readonly jobs: InvoiceLinesExportJobsService) {}

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Bắt đầu job xuất Excel bảng kê HHDV' })
  @Post()
  start(
    @Body() query: QueryInvoiceLinesDto,
    @Request() req: AuthedRequest,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.jobs.start(query, userIdOf(req), branchId);
  }

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Lịch sử job xuất của người dùng' })
  @Get('history')
  history(
    @Request() req: AuthedRequest,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.jobs.runner.listHistoryForUser(
      userIdOf(req),
      page ? Number(page) : undefined,
      pageSize ? Number(pageSize) : undefined,
    );
  }

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Luồng tiến độ (SSE)' })
  @Sse('progress')
  progress(@Request() req: AuthedRequest) {
    return exportProgressStream(this.jobs.runner, userIdOf(req));
  }

  @RequirePermissions(READ_INVOICE)
  @ApiOperation({ summary: 'Tải file đã xuất' })
  @Get(':jobId/download')
  download(
    @Param('jobId') jobId: string,
    @Request() req: AuthedRequest,
    @Res() res: Response,
  ) {
    sendReadyExportFile(this.jobs.runner, jobId, userIdOf(req), res);
  }
}
