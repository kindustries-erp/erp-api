import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { FlowCommandDto, toFlowMeta } from '@/v2/core/flows/base';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
import { AllocateDebtDto } from '../dto/allocate-debt.dto';
import { GarageDebtAllocationFlowService } from '../services/garage-debt-allocation-flow.service';
import { actorOf, type RequestWithUser } from './flow-controller.helper';

const UPDATE = { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.UPDATE };
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_DEBTS',
    actionType,
    entityType: 'DEBT_ALLOCATION_GARAGE',
  });

/** Phân bổ thủ công và đảo phân bổ công nợ garage. Cả hai bắt buộc `Idempotency-Key`, trả `FlowResult`. */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/debts/allocations')
export class DebtAllocationsController {
  constructor(private readonly flow: GarageDebtAllocationFlowService) {}

  @RequirePermissions(UPDATE)
  @audit('ALLOCATE')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Phân bổ vào khoản nợ' })
  @Post()
  allocate(
    @Body() dto: AllocateDebtDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    const { dryRun, note, ...input } = dto;
    const meta = toFlowMeta({ dryRun, note }, key, actorOf(req));
    return this.flow.allocate(branchId, input, meta);
  }

  @RequirePermissions(UPDATE)
  @audit('REVERSE_ALLOCATION')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Đảo một phân bổ' })
  @Post(':id/reverse')
  reverse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FlowCommandDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.flow.reverseAllocation(
      branchId,
      id,
      toFlowMeta(dto, key, actorOf(req)),
    );
  }
}
