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

import {
  BranchScoped,
  StrictBranchId,
} from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { toFlowMeta } from '@/v2/core/flows/base';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  actorOf,
  type RequestWithUser,
} from '@/v2/modules/cashflow-garage/controllers/flow-controller.helper';

import {
  QuerySettlementStatementsDto,
  ReleaseDebtDto,
  SettleDebtDto,
} from '../dto/case-settlement-request.dto';
import { CaseReleaseService } from '../services/case-release.service';
import { CaseSettleService } from '../services/case-settle.service';
import type { SettlementCaller } from '../services/case-settlement-access.service';
import { CaseSettlementQueryService } from '../services/case-settlement-query.service';

const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_DEBTS',
    actionType,
    entityType: 'CASE_SETTLEMENT_GARAGE',
  });

const callerOf = (
  req: RequestWithUser,
  branchId: string | undefined,
  strictBranchId: string | undefined,
): SettlementCaller => ({
  userId: actorOf(req) ?? '',
  branchId,
  strictBranchId,
});

/**
 * Thanh toán theo khoản của phiếu dịch vụ garage: tiền, sao kê, hóa đơn trong một lệnh. Quyền chung là xem công
 * nợ garage; mỗi bước kiểm thêm quyền như khi làm riêng, thiếu thì 403. Lệnh ghi bắt buộc `Idempotency-Key`,
 * trả `FlowResult`; lỗi nghiệp vụ là 400 `{ message, issues }`.
 */
@ApiTags('case-settlement-process-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@RequirePermissions({
  resource: ErpResource.GARAGE_DEBTS,
  action: ErpAction.READ,
})
@Controller('api/v2/case-settlement-process-garage')
export class CaseSettlementController {
  constructor(
    private readonly queries: CaseSettlementQueryService,
    private readonly settlement: CaseSettleService,
    private readonly releases: CaseReleaseService,
  ) {}

  @ApiOperation({ summary: 'Tiền, sao kê, hóa đơn của từng khoản' })
  @Get('cases/:caseId')
  forCase(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strictBranchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.queries.forCase(
      callerOf(req, branchId, strictBranchId),
      caseId,
    );
  }

  @ApiOperation({ summary: 'Dòng sao kê, sổ quỹ dùng được cho khoản' })
  @Get('debts/:debtId/statement-candidates')
  statementCandidates(
    @Param('debtId', ParseUUIDPipe) debtId: string,
    @Query() query: QuerySettlementStatementsDto,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strictBranchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.queries.statementCandidates(
      callerOf(req, branchId, strictBranchId),
      debtId,
      query,
    );
  }

  @audit('SETTLE')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({
    summary: 'Thu, chi, bổ sung chứng từ; `dryRun` để xem trước',
  })
  @Post('settle')
  settle(
    @Body() dto: SettleDebtDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strictBranchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.settlement.settle(
      callerOf(req, branchId, strictBranchId),
      dto,
      toFlowMeta(dto, key, actorOf(req)),
    );
  }

  @audit('RELEASE')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({
    summary: 'Gỡ sao kê, hóa đơn hoặc hủy phiếu; `dryRun` để xem trước',
  })
  @Post('release')
  release(
    @Body() dto: ReleaseDebtDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strictBranchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.releases.release(
      callerOf(req, branchId, strictBranchId),
      dto,
      toFlowMeta(dto, key, actorOf(req)),
    );
  }
}
