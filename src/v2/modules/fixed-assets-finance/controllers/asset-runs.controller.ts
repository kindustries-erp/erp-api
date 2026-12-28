import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import {
  AssetReportQueryDto,
  PostRunDto,
  ReopenRunDto,
  RunPreviewQueryDto,
} from '../dto/asset-run.dto';
import { AssetReportService } from '../services/asset-report.service';
import { AssetRunQueryService } from '../services/asset-run-query.service';
import { AssetRunService } from '../services/asset-run.service';
import {
  actorOf,
  auditAssets,
  canAssets,
  type RequestWithUser,
} from './controller.helpers';

/** Khấu hao, phân bổ hằng tháng và báo cáo. */
@ApiTags('fixed_assets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({ record: { table: 'fixed_asset_runs_finance' } })
@Controller('api/v2/fixed-assets-finance')
export class AssetRunsController {
  constructor(
    private readonly runs: AssetRunService,
    private readonly query: AssetRunQueryService,
    private readonly reports: AssetReportService,
  ) {}

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Bảng tính một tháng, tổng hoặc một chi nhánh' })
  @Get('runs')
  preview(
    @Query() query: RunPreviewQueryDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.query.preview(query.period, branchId);
  }

  @RequirePermissions(canAssets(ErpAction.APPROVE))
  @AuditLog(auditAssets('POST_RUN'))
  @ApiOperation({ summary: 'Chốt tháng của một chi nhánh, sinh bút toán' })
  @Post('runs')
  post(
    @Body() dto: PostRunDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.runs.post(dto.period, dto.branchId ?? branchId, actorOf(req));
  }

  @RequirePermissions(canAssets(ErpAction.APPROVE))
  @AuditLog(auditAssets('REOPEN_RUN'))
  @ApiOperation({ summary: 'Bỏ chốt tháng mới nhất, bắt buộc lý do' })
  @Post('runs/:id/reopen')
  reopen(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReopenRunDto,
    @Req() req: RequestWithUser,
  ) {
    return this.runs.reopen(id, dto.reason, actorOf(req));
  }

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Tăng giảm, chi phí theo tháng, so với sổ cái' })
  @Get('report')
  report(
    @Query() query: AssetReportQueryDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.reports.report(query.from, query.to, branchId);
  }
}
