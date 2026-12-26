import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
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
import { CreateReceiptFromLineDto } from '../dto/create-receipt-from-line.dto';
import { DebtDiagnosisReceiptService } from '../services/debt-diagnosis-receipt.service';

/** Lập phiếu thu từ dòng tiền trong chat. Ghi công nợ nên cần quyền tạo phiếu thu chi, không phải quyền xem công nợ. */
@ApiTags('debt-diagnosis-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/debt-diagnosis-garage/receipts')
export class DebtDiagnosisReceiptsController {
  constructor(private readonly receipts: DebtDiagnosisReceiptService) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.CREATE,
  })
  @AuditLog({
    module: 'GARAGE_CASHFLOW',
    actionType: 'CREATE',
    entityType: 'CASHFLOW_VOUCHER_GARAGE',
  })
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({
    summary: 'Lập phiếu thu từ dòng tiền: ghi phiếu, trừ nợ và gắn dòng tiền',
  })
  @Post()
  create(
    @Body() dto: CreateReceiptFromLineDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: { user?: { sub?: string } },
  ) {
    const meta = toFlowMeta({ dryRun: dto.dryRun }, key, req.user?.sub);
    return this.receipts.create(branchId, dto, meta);
  }
}
