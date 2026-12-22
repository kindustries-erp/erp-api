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
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { FlowCommandDto, toFlowMeta } from '@/v2/core/flows/base';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { NetoffCommandDto, QueryNetoffSuggestionsDto } from '../dto/netoff.dto';
import {
  NetoffFlowFinanceService,
  type NetoffCaller,
} from '../netoff-flow-finance.service';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Một trong hai quyền theo hành động; facade kiểm tiếp theo nguồn thật của dòng tiền. */
const any = (action: ErpAction) => [
  { resource: ErpResource.BANK_STATEMENTS, action },
  { resource: ErpResource.CASH_STATEMENTS, action },
];

/**
 * Cấn trừ dòng tiền V2 (sao kê/sổ quỹ) ↔ hóa đơn: trừ công nợ hóa đơn thật.
 * Lệnh ghi trả `FlowResult`, bắt buộc header `Idempotency-Key`; lỗi là 400 `{ message, issues }`.
 */
@ApiTags('netoff-flow-finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/netoff-flow-finance')
export class NetoffController {
  constructor(private readonly facade: NetoffFlowFinanceService) {}

  private caller(
    req: RequestWithUser,
    branchId: string | undefined,
  ): NetoffCaller {
    return { userId: req.user?.sub ?? '', branchId };
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Số đã cấn, còn lại và các phân bổ của dòng tiền' })
  @Get('sources/:sourceId')
  detail(
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.detail(this.caller(req, branchId), sourceId);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Hóa đơn còn dư có thể cấn với dòng tiền' })
  @Get('sources/:sourceId/suggestions')
  suggestions(
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Query() query: QueryNetoffSuggestionsDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.suggestions(this.caller(req, branchId), sourceId, query);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({
    summary: 'Đối tượng của dòng tiền, hóa đơn còn nợ và đề xuất phân bổ',
  })
  @Get('sources/:sourceId/partner')
  partner(
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.partner(this.caller(req, branchId), sourceId);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Lịch sử cấn trừ, gồm cả phân bổ đã đảo' })
  @Get('sources/:sourceId/history')
  history(
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.history(this.caller(req, branchId), sourceId);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Dòng tiền đã cấn vào một hóa đơn' })
  @Get('targets/:targetId/allocations')
  targetAllocations(
    @Param('targetId', ParseUUIDPipe) targetId: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.targetAllocations(this.caller(req, branchId), targetId);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Dòng tiền còn cấn được vào một hóa đơn' })
  @Get('targets/:targetId/suggestions')
  targetSuggestions(
    @Param('targetId', ParseUUIDPipe) targetId: string,
    @Query() query: QueryNetoffSuggestionsDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.targetSuggestions(
      this.caller(req, branchId),
      targetId,
      query,
    );
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({
    summary:
      'Cấn trừ (kèm đảo phân bổ cũ nếu đổi số); `dryRun` để xem trước số dư và lỗi',
  })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @AuditLog({ actionType: 'NETOFF_ALLOCATE' })
  @Post('allocations')
  allocate(
    @Body() dto: NetoffCommandDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.allocate(
      this.caller(req, branchId),
      dto,
      toFlowMeta(dto, key, req.user?.sub),
    );
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Đảo một phân bổ cấn trừ, `note` là lý do' })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @AuditLog({ actionType: 'NETOFF_REVERSE' })
  @Post('allocations/:allocationId/reverse')
  reverse(
    @Param('allocationId', ParseUUIDPipe) allocationId: string,
    @Body() dto: FlowCommandDto,
    @IdempotencyKey() key: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.reverse(
      this.caller(req, branchId),
      allocationId,
      toFlowMeta(dto, key, req.user?.sub),
    );
  }
}
