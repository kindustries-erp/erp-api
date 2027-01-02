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
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CompareReconciliationDto } from '@/v2/core/engines/reconciliation';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  ApplyReconciliationDto,
  FileReconciliationDto,
  QueryReconciliationDto,
  RevertReconciliationDto,
} from '../dto/reconciliation-finance.dto';
import { ReconciliationFinanceService } from '../reconciliation-finance.service';
import { XLSX_MIME } from '../services/reconciliation-finance-file.service';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Một trong hai quyền theo hành động; facade kiểm tiếp theo nguồn thật của lô. */
const any = (action: ErpAction) => [
  { resource: ErpResource.BANK_STATEMENTS, action },
  { resource: ErpResource.CASH_STATEMENTS, action },
];

/**
 * Đối soát dành cho kế toán tổng nên không đọc chi nhánh đang chọn. Controller cố ý không gắn `@BranchScoped`:
 * tài khoản giới hạn chi nhánh bị guard trả 403.
 */
const caller = (req: RequestWithUser) => ({
  userId: req.user?.sub ?? '',
  branchId: undefined,
});

function asDownload(res: Response, fileName: string, buffer: Buffer) {
  res.set({
    'Content-Type': XLSX_MIME,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    'Access-Control-Expose-Headers': 'Content-Disposition',
  });
  return new StreamableFile(buffer);
}

/** Lô đối soát: áp dụng, bỏ, lịch sử, hoàn tác; tải lại file của các lô cũ làm bằng Excel. */
@ApiTags('netoff-flow-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/netoff-flow-finance/reconciliation')
export class ReconciliationFinanceController {
  constructor(private readonly facade: ReconciliationFinanceService) {}

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Lịch sử ghi và hoàn tác' })
  @Get('history')
  history(@Query() query: QueryReconciliationDto, @Req() req: RequestWithUser) {
    return this.facade.history(caller(req), query);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'So sánh số liệu sau hai lần ghi' })
  @Get('compare')
  compare(
    @Query() query: CompareReconciliationDto,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.compare(caller(req), query.toId, query.fromId);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Khác biệt và lỗi của một lô' })
  @Get(':batchId')
  detail(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.detail(caller(req), batchId);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({
    summary: 'Tải lại file của lô (variant=result: file kết quả sau khi áp)',
  })
  @Get(':batchId/file')
  async file(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Query() query: FileReconciliationDto,
    @Req() req: RequestWithUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.facade.file(
      caller(req),
      batchId,
      query.variant ?? 'original',
    );
    return asDownload(res, file.fileName, file.buffer);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Áp dụng các thay đổi đã chọn của lô' })
  @AuditLog({ actionType: 'NETOFF_RECONCILIATION_APPLY' })
  @Post(':batchId/apply')
  apply(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body() dto: ApplyReconciliationDto,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.apply(caller(req), batchId, dto.changeIds);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Bỏ lô chưa áp dụng, không ghi số liệu' })
  @AuditLog({ actionType: 'NETOFF_RECONCILIATION_DISCARD' })
  @Post(':batchId/discard')
  discard(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.discard(caller(req), batchId);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Hoàn tác một lô đã áp (dryRun để xem trước)' })
  @AuditLog({ actionType: 'NETOFF_RECONCILIATION_REVERT' })
  @Post(':batchId/revert')
  revert(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body() dto: RevertReconciliationDto,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.revert(caller(req), batchId, dto.dryRun ?? false);
  }
}
