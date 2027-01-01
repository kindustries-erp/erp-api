import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  actorOf,
  type RequestWithUser,
} from '../controllers/flow-controller.helper';
import { ExportReconciliationGarageDto } from './dto/reconciliation-garage.dto';
import {
  SaveWebDraftDto,
  WebSessionVersionDto,
} from './dto/reconciliation-garage-web.dto';
import { toReconciliationGarageScope } from './helpers/reconciliation-garage-scope.helper';
import { ReconciliationGarageWebService } from './services/reconciliation-garage-web.service';

const perm = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_CASHFLOW,
  action,
});

/** Đối soát PDV trực tiếp trên web. Áp dụng, bỏ, hoàn tác lô dùng route chung `:batchId/...`. */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/reconciliation/web-sessions')
export class ReconciliationGarageWebController {
  constructor(private readonly web: ReconciliationGarageWebService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @AuditLog({
    module: 'GARAGE_CASHFLOW',
    actionType: 'RECONCILIATION_WEB_OPEN',
    entityType: 'GARAGE_CASE_RECONCILIATION',
  })
  @ApiOperation({
    summary: 'Mở phiên đối soát trên web; còn nháp cùng phạm vi thì trả lại',
  })
  @Post()
  open(
    @Body() dto: ExportReconciliationGarageDto,
    @Req() req: RequestWithUser,
  ) {
    return this.web.open(toReconciliationGarageScope(dto), actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Các phiên của tôi còn ô chưa ghi' })
  @Get()
  list(@Req() req: RequestWithUser) {
    return this.web.list(actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Sáu sheet và nháp của phiên (chỉ chủ phiên)' })
  @Get(':sessionId')
  get(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: RequestWithUser,
  ) {
    return this.web.get(sessionId, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @ApiOperation({ summary: 'Lưu nháp; bản đã cũ thì trả 409' })
  @Put(':sessionId/draft')
  saveDraft(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: SaveWebDraftDto,
    @Req() req: RequestWithUser,
  ) {
    return this.web.saveDraft(sessionId, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Lấy số liệu mới, giữ các ô đã điền' })
  @Post(':sessionId/refresh')
  refresh(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: WebSessionVersionDto,
    @Req() req: RequestWithUser,
  ) {
    return this.web.refresh(sessionId, dto.version, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @ApiOperation({ summary: 'Kiểm tra nháp, tạo lô chờ áp dụng; chưa ghi' })
  @Post(':sessionId/preview')
  preview(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: WebSessionVersionDto,
    @Req() req: RequestWithUser,
  ) {
    return this.web.preview(sessionId, dto.version, actorOf(req));
  }
}
