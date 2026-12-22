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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';

import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  ApplyReconciliationDto,
  ExportReconciliationDto,
  FileReconciliationDto,
  QueryReconciliationDto,
  RevertReconciliationDto,
} from '../dto/reconciliation-finance.dto';
import { RECON_MAX_FILE_BYTES } from '../helpers/reconciliation-finance-columns';
import {
  ReconciliationFinanceService,
  type ReconUploadedFile,
} from '../reconciliation-finance.service';
import { XLSX_MIME } from '../services/reconciliation-finance-file.service';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Một trong hai quyền theo hành động; facade kiểm tiếp theo nguồn thật của lô. */
const any = (action: ErpAction) => [
  { resource: ErpResource.BANK_STATEMENTS, action },
  { resource: ErpResource.CASH_STATEMENTS, action },
];

const caller = (req: RequestWithUser, branchId: string | undefined) => ({
  userId: req.user?.sub ?? '',
  branchId,
});

function asDownload(res: Response, fileName: string, buffer: Buffer) {
  res.set({
    'Content-Type': XLSX_MIME,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    'Access-Control-Expose-Headers': 'Content-Disposition',
  });
  return new StreamableFile(buffer);
}

/** Đối chiếu bằng file Excel: tải, upload xem trước, áp dụng, bỏ lô, lịch sử, hoàn tác, file kết quả. */
@ApiTags('netoff-flow-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/netoff-flow-finance/reconciliation')
export class ReconciliationFinanceController {
  constructor(private readonly facade: ReconciliationFinanceService) {}

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Tải file đối chiếu (Excel) kèm số đang cấn' })
  @AuditLog({ actionType: 'NETOFF_RECONCILIATION_EXPORT' })
  @Post('export')
  async export(
    @Body() dto: ExportReconciliationDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.facade.export(caller(req, branchId), dto);
    return asDownload(res, file.fileName, file.buffer);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Upload file đã sửa và xem khác biệt, chưa ghi' })
  @ApiConsumes('multipart/form-data')
  @Post('preview')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: RECON_MAX_FILE_BYTES } }),
  )
  preview(
    @UploadedFile() file: ReconUploadedFile | undefined,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.preview(caller(req, branchId), file);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Lịch sử tải, upload, hoàn tác' })
  @Get('history')
  history(
    @Query() query: QueryReconciliationDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.history(caller(req, branchId), query);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Khác biệt và lỗi của một lô' })
  @Get(':batchId')
  detail(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.detail(caller(req, branchId), batchId);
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
    @CurrentBranchId() branchId: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.facade.file(
      caller(req, branchId),
      batchId,
      query.variant ?? 'original',
    );
    return asDownload(res, file.fileName, file.buffer);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Áp dụng các thay đổi đã chọn của lô upload' })
  @AuditLog({ actionType: 'NETOFF_RECONCILIATION_APPLY' })
  @Post(':batchId/apply')
  apply(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body() dto: ApplyReconciliationDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.apply(caller(req, branchId), batchId, dto.changeIds);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Bỏ lô upload chưa áp dụng, không ghi số liệu' })
  @AuditLog({ actionType: 'NETOFF_RECONCILIATION_DISCARD' })
  @Post(':batchId/discard')
  discard(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.discard(caller(req, branchId), batchId);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Hoàn tác một lô đã áp (dryRun để xem trước)' })
  @AuditLog({ actionType: 'NETOFF_RECONCILIATION_REVERT' })
  @Post(':batchId/revert')
  revert(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body() dto: RevertReconciliationDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.revert(
      caller(req, branchId),
      batchId,
      dto.dryRun ?? false,
    );
  }
}
