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

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/audit-core/decorators/audit-log.decorator';
import { ErpBranchId } from '@/v2/core/branches-core';
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';

import {
  actorOf,
  type RequestWithUser,
} from '../controllers/flow-controller.helper';
import {
  ApplyGarageReconDto,
  ExportGarageReconDto,
  QueryGarageReconDto,
  RevertGarageReconDto,
} from './dto/garage-recon.dto';
import {
  GarageCaseReconciliationService,
  type GarageReconUploadedFile,
} from './garage-case-reconciliation.service';
import { GARAGE_RECON_MAX_FILE_BYTES } from './helpers/garage-recon-columns';
import { XLSX_MIME } from './services/garage-recon-file.service';

const perm = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_CASHFLOW,
  action,
});
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_CASHFLOW',
    actionType,
    entityType: 'GARAGE_CASE_RECONCILIATION',
  });

const caller = (req: RequestWithUser, branchId: string | undefined) => ({
  userId: actorOf(req),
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

/** Đối chiếu thu chi phiếu dịch vụ bằng file Excel: tải, xem trước, áp dụng tạo phiếu, lịch sử, hoàn tác. */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/reconciliation')
export class GarageCaseReconciliationController {
  constructor(private readonly facade: GarageCaseReconciliationService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @audit('RECONCILIATION_EXPORT')
  @ApiOperation({ summary: 'Tải file đối chiếu thu chi PDV (Excel)' })
  @Post('export')
  async export(
    @Body() dto: ExportGarageReconDto,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.facade.export(caller(req, branchId), dto);
    return asDownload(res, file.fileName, file.buffer);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @ApiOperation({ summary: 'Upload file đã điền và xem khác biệt, chưa ghi' })
  @ApiConsumes('multipart/form-data')
  @Post('preview')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: GARAGE_RECON_MAX_FILE_BYTES },
    }),
  )
  preview(
    @UploadedFile() file: GarageReconUploadedFile | undefined,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.preview(caller(req, branchId), file);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Lịch sử tải, upload, hoàn tác' })
  @Get('history')
  history(
    @Query() query: QueryGarageReconDto,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.history(caller(req, branchId), query);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Khác biệt và lỗi của một lô' })
  @Get(':batchId')
  detail(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.detail(caller(req, branchId), batchId);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Tải lại file của lô' })
  @Get(':batchId/file')
  async file(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.facade.file(caller(req, branchId), batchId);
    return asDownload(res, file.fileName, file.buffer);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @audit('RECONCILIATION_APPLY')
  @ApiOperation({ summary: 'Tạo các phiếu thu chi đã chọn của lô upload' })
  @Post(':batchId/apply')
  apply(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body() dto: ApplyGarageReconDto,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.apply(caller(req, branchId), batchId, dto.changeIds);
  }

  @RequirePermissions(perm(ErpAction.CREATE), perm(ErpAction.DELETE))
  @audit('RECONCILIATION_REVERT')
  @ApiOperation({
    summary: 'Hoàn tác lô đã áp: hủy phiếu chưa bị sửa (dryRun để xem trước)',
  })
  @Post(':batchId/revert')
  revert(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body() dto: RevertGarageReconDto,
    @Req() req: RequestWithUser,
    @ErpBranchId() branchId: string | undefined,
  ) {
    return this.facade.revert(
      caller(req, branchId),
      batchId,
      dto.dryRun ?? false,
    );
  }
}
