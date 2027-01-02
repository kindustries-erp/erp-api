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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import {
  PayrollPeriodDto,
  PayrollSummaryDto,
  ReopenRunDto,
} from '../dto/payroll.dto';
import { buildPayrollWorkbook } from '../export/payroll-workbook.builder';
import { requireBranch } from '../helpers/payroll-period.helper';
import { PayrollRunService } from '../services/payroll-run.service';
import { PayrollSheetService } from '../services/payroll-sheet.service';
import { PayrollSummaryService } from '../services/payroll-summary.service';
import {
  actorIdOf,
  auditPayroll,
  canPayroll,
  type RequestWithUser,
  sendXlsx,
} from './controller.helpers';

/** Bảng lương tháng theo chi nhánh: xem, xuất Excel, chốt và bỏ chốt. */
@ApiTags('payroll')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({
  record: { table: 'payroll_runs_finance' },
  queryParam: 'branchId',
})
@Controller('api/v2/payroll-finance')
export class PayrollRunsController {
  constructor(
    private readonly sheets: PayrollSheetService,
    private readonly runs: PayrollRunService,
    private readonly summaries: PayrollSummaryService,
  ) {}

  @RequirePermissions(canPayroll(ErpAction.READ))
  @ApiOperation({ summary: 'Tổng hợp lương tháng, mỗi chi nhánh một dòng' })
  @Get('overview')
  overview(
    @Query() query: PayrollPeriodDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.sheets.overview(query.period, query.branchId ?? branchId);
  }

  @RequirePermissions(canPayroll(ErpAction.READ))
  @ApiOperation({
    summary: 'Tổng hợp lương đã chốt theo chi nhánh, tháng hoặc phòng ban',
  })
  @Get('summary')
  summary(
    @Query() query: PayrollSummaryDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.summaries.summary(
      query.from,
      query.to,
      query.groupBy,
      query.branchId ?? branchId,
    );
  }

  @RequirePermissions(canPayroll(ErpAction.READ))
  @ApiOperation({ summary: 'Bảng lương tháng của một chi nhánh' })
  @Get('sheet')
  sheet(
    @Query() query: PayrollPeriodDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.sheets.sheet(
      query.period,
      requireBranch(query.branchId ?? branchId),
    );
  }

  @RequirePermissions(canPayroll(ErpAction.READ))
  @AuditLog(auditPayroll('EXPORT_SHEET'))
  @ApiOperation({ summary: 'Xuất bảng lương ra Excel' })
  @Get('sheet/export')
  async export(
    @Query() query: PayrollPeriodDto,
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const sheet = await this.sheets.sheet(
      query.period,
      requireBranch(query.branchId ?? branchId),
    );
    sendXlsx(
      res,
      `Bang_luong_${query.period}`,
      await buildPayrollWorkbook(sheet),
    );
  }

  @RequirePermissions(canPayroll(ErpAction.APPROVE))
  @AuditLog(auditPayroll('LOCK_RUN'))
  @ApiOperation({ summary: 'Chốt lương tháng của một chi nhánh' })
  @Post('runs')
  lock(
    @Body() dto: PayrollPeriodDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.runs.lock(
      dto.period,
      requireBranch(dto.branchId ?? branchId),
      actorIdOf(req),
    );
  }

  @RequirePermissions(canPayroll(ErpAction.APPROVE))
  @AuditLog(auditPayroll('REOPEN_RUN'))
  @ApiOperation({ summary: 'Bỏ chốt tháng mới nhất, bắt buộc lý do' })
  @Post('runs/:id/reopen')
  reopen(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReopenRunDto,
    @Req() req: RequestWithUser,
  ) {
    return this.runs.reopen(id, dto.reason, actorIdOf(req));
  }
}
