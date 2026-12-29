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
  AllocateDebtInvoicesDto,
  QueryDebtInvoiceCandidatesDto,
  ReverseDebtInvoicesDto,
} from '../dto/debt-invoices-request.dto';
import { DebtInvoicesCommandService } from '../services/debt-invoices-command.service';
import { DebtInvoicesQueryService } from '../services/debt-invoices-query.service';

const INVOICES = { resource: ErpResource.INVOICES, action: ErpAction.READ };
const debts = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_DEBTS,
  action,
});
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_DEBTS',
    actionType,
    entityType: 'DEBT_INVOICE_GARAGE',
  });

interface RequestWithUser {
  user?: { sub?: string };
}

/**
 * Cấn hóa đơn vào từng khoản công nợ của phiếu dịch vụ garage. Không làm giảm công nợ.
 * Lệnh ghi bắt buộc `Idempotency-Key`, trả `FlowResult`; lỗi nghiệp vụ là 400 `{ message, issues }`.
 */
@ApiTags('debt-invoices-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped()
@Controller('api/v2/debt-invoices-garage')
export class DebtInvoicesGarageController {
  constructor(
    private readonly queries: DebtInvoicesQueryService,
    private readonly commands: DebtInvoicesCommandService,
  ) {}

  @RequirePermissions(debts(ErpAction.READ), INVOICES)
  @ApiOperation({ summary: 'Hóa đơn theo từng khoản nợ của phiếu và đề xuất' })
  @Get('cases/:caseId')
  forCase(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strictBranchId: string | undefined,
  ) {
    return this.queries.forCase({ branchId, strictBranchId }, caseId);
  }

  @RequirePermissions(debts(ErpAction.UPDATE), INVOICES)
  @ApiOperation({ summary: 'Hóa đơn cấn được vào một khoản nợ' })
  @Get('debts/:debtId/candidates')
  candidates(
    @Param('debtId', ParseUUIDPipe) debtId: string,
    @Query() query: QueryDebtInvoiceCandidatesDto,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strictBranchId: string | undefined,
  ) {
    return this.queries.candidates({ branchId, strictBranchId }, debtId, query);
  }

  @RequirePermissions(debts(ErpAction.UPDATE), INVOICES)
  @audit('ALLOCATE_INVOICE')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({
    summary: 'Cấn hóa đơn vào khoản nợ, tự gắn hóa đơn vào phiếu',
  })
  @Post('allocations')
  allocate(
    @Body() dto: AllocateDebtInvoicesDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strictBranchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.commands.allocate(
      { branchId, strictBranchId },
      dto.lines,
      toFlowMeta(dto, key, req.user?.sub),
    );
  }

  @RequirePermissions(debts(ErpAction.UPDATE), INVOICES)
  @audit('RELEASE_INVOICE')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Gỡ cấn hóa đơn, `note` là lý do' })
  @Post('allocations/reverse')
  reverse(
    @Body() dto: ReverseDebtInvoicesDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strictBranchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.commands.release(
      { branchId, strictBranchId },
      dto.allocationIds,
      toFlowMeta(dto, key, req.user?.sub),
    );
  }
}
