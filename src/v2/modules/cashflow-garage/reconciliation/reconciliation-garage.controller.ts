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
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  actorOf,
  type RequestWithUser,
} from '../controllers/flow-controller.helper';
import {
  ApplyReconciliationGarageDto,
  ExportReconciliationGarageDto,
  FileReconciliationGarageDto,
  QueryReconciliationGarageDto,
  RevertReconciliationGarageDto,
} from './dto/reconciliation-garage.dto';
import {
  ReconciliationGarageService,
  type ReconciliationGarageUploadedFile,
} from './reconciliation-garage.service';
import { RECONCILIATION_GARAGE_MAX_FILE_BYTES } from './helpers/reconciliation-garage-columns';
import { XLSX_MIME } from './services/reconciliation-garage-file.service';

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

/** Đối chiếu PDV không theo chi nhánh: garage coi chi nhánh là field tùy chọn của phiếu. */
const caller = (req: RequestWithUser) => ({ userId: actorOf(req) });

function asDownload(res: Response, fileName: string, buffer: Buffer) {
  res.set({
    'Content-Type': XLSX_MIME,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    'Access-Control-Expose-Headers': 'Content-Disposition',
  });
  return new StreamableFile(buffer);
}

/** Đối soát thu chi, hóa đơn phiếu dịch vụ bằng file Excel: tải, xem trước, áp dụng tạo phiếu, lịch sử, hoàn tác. */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/reconciliation')
export class ReconciliationGarageController {
  constructor(private readonly facade: ReconciliationGarageService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @audit('RECONCILIATION_EXPORT')
  @ApiOperation({ summary: 'Tải file đối soát thu chi, hóa đơn PDV (Excel)' })
  @Post('export')
  async export(
    @Body() dto: ExportReconciliationGarageDto,
    @Req() req: RequestWithUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.facade.export(caller(req), dto);
    return asDownload(res, file.fileName, file.buffer);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @ApiOperation({ summary: 'Upload file đã điền và xem khác biệt, chưa ghi' })
  @ApiConsumes('multipart/form-data')
  @Post('preview')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: RECONCILIATION_GARAGE_MAX_FILE_BYTES },
    }),
  )
  preview(
    @UploadedFile() file: ReconciliationGarageUploadedFile | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.preview(caller(req), file);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Lịch sử tải, upload, hoàn tác' })
  @Get('history')
  history(
    @Query() query: QueryReconciliationGarageDto,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.history(caller(req), query);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Khác biệt và lỗi của một lô' })
  @Get(':batchId')
  detail(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.detail(caller(req), batchId);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'Tải lại file của lô (variant=result: file kết quả sau khi áp)',
  })
  @Get(':batchId/file')
  async file(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Query() query: FileReconciliationGarageDto,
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

  @RequirePermissions(perm(ErpAction.CREATE))
  @audit('RECONCILIATION_APPLY')
  @ApiOperation({ summary: 'Tạo các phiếu thu chi đã chọn của lô upload' })
  @Post(':batchId/apply')
  apply(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body() dto: ApplyReconciliationGarageDto,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.apply(caller(req), batchId, dto.changeIds);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @audit('RECONCILIATION_DISCARD')
  @ApiOperation({ summary: 'Bỏ lô upload chưa áp dụng (không ghi gì)' })
  @Post(':batchId/discard')
  discard(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.discard(caller(req), batchId);
  }

  @RequirePermissions(perm(ErpAction.CREATE), perm(ErpAction.DELETE))
  @audit('RECONCILIATION_REVERT')
  @ApiOperation({
    summary: 'Hoàn tác lô đã áp: hủy phiếu chưa bị sửa (dryRun để xem trước)',
  })
  @Post(':batchId/revert')
  revert(
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body() dto: RevertReconciliationGarageDto,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.revert(caller(req), batchId, dto.dryRun ?? false);
  }
}
