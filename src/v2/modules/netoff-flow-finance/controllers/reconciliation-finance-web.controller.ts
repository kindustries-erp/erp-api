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

import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import {
  FinanceWebVersionDto,
  OpenFinanceWebSessionDto,
  SaveFinanceWebDraftDto,
} from '../dto/reconciliation-finance-web.dto';
import { ReconciliationFinanceWebService } from '../reconciliation-finance-web.service';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Một trong hai quyền theo hành động; facade kiểm tiếp theo nguồn thật của phiên. */
const any = (action: ErpAction) => [
  { resource: ErpResource.BANK_STATEMENTS, action },
  { resource: ErpResource.CASH_STATEMENTS, action },
];

const caller = (req: RequestWithUser, branchId: string | undefined) => ({
  userId: req.user?.sub ?? '',
  branchId,
});

/** Đối soát sao kê và hóa đơn ngay trên web. Áp dụng, bỏ, hoàn tác lô dùng route chung `:batchId/...`. */
@ApiTags('netoff-flow-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/netoff-flow-finance/reconciliation/web-sessions')
export class ReconciliationFinanceWebController {
  constructor(private readonly facade: ReconciliationFinanceWebService) {}

  @RequireAnyPermissions(...any(ErpAction.READ))
  @AuditLog({ actionType: 'NETOFF_RECONCILIATION_WEB_OPEN' })
  @ApiOperation({ summary: 'Mở phiên đối soát; còn nháp cùng kỳ thì trả lại' })
  @Post()
  open(
    @Body() dto: OpenFinanceWebSessionDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.open(caller(req, branchId), dto);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Các phiên của tôi còn ô chưa ghi' })
  @Get()
  list(
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.list(caller(req, branchId));
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Số liệu và nháp của phiên (chỉ chủ phiên)' })
  @Get(':sessionId')
  get(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.get(caller(req, branchId), sessionId);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Lưu nháp; bản đã cũ thì trả 409' })
  @Put(':sessionId/draft')
  saveDraft(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: SaveFinanceWebDraftDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.saveDraft(caller(req, branchId), sessionId, dto);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Lấy số liệu mới, giữ các ô đã điền' })
  @Post(':sessionId/refresh')
  refresh(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: FinanceWebVersionDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.refresh(caller(req, branchId), sessionId, dto.version);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Kiểm tra nháp, tạo lô chờ áp dụng; chưa ghi' })
  @Post(':sessionId/preview')
  preview(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: FinanceWebVersionDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.preview(caller(req, branchId), sessionId, dto.version);
  }
}
