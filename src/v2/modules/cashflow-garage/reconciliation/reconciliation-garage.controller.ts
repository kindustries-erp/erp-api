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

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CompareReconciliationDto } from '@/v2/core/engines/reconciliation';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  actorOf,
  type RequestWithUser,
} from '../controllers/flow-controller.helper';
import {
  ApplyReconciliationGarageDto,
  FileReconciliationGarageDto,
  QueryReconciliationGarageDto,
  RevertReconciliationGarageDto,
} from './dto/reconciliation-garage.dto';
import { ReconciliationGarageService } from './reconciliation-garage.service';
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

/** Lô đối soát thu chi, hóa đơn phiếu dịch vụ: ghi, bỏ, hoàn tác, lịch sử. Lô tạo ở trang web; lô file Excel cũ vẫn tải lại và hoàn tác được. */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/reconciliation')
export class ReconciliationGarageController {
  constructor(private readonly facade: ReconciliationGarageService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Lịch sử các lần đối soát' })
  @Get('history')
  history(
    @Query() query: QueryReconciliationGarageDto,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.history(caller(req), query);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'So sánh số liệu sau hai lần ghi' })
  @Get('compare')
  compare(
    @Query() query: CompareReconciliationDto,
    @Req() req: RequestWithUser,
  ) {
    return this.facade.compare(caller(req), query.toId, query.fromId);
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
    summary:
      'Tải lại file của lô Excel cũ (variant=result: file kết quả sau khi áp)',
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
  @ApiOperation({ summary: 'Ghi các thay đổi đã chọn của lô' })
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
  @ApiOperation({ summary: 'Bỏ lô chưa áp dụng (không ghi gì)' })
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
