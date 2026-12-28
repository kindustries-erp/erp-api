import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { FlowCommandDto, toFlowMeta } from '@/v2/core/flows/base';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKey,
} from '@/v2/core/platform/flow-idempotency';
import {
  CreateCashflowVoucherGarageDto,
  UpdateCashflowVoucherGarageDto,
} from '../dto/create-cashflow-voucher-garage.dto';
import { ChangeVoucherStatusDto } from '../dto/allocate-debt.dto';
import { GarageDebtsFlowService } from '../services/garage-debts-flow.service';
import { GarageManagementCandidatesService } from '../services/garage-management-candidates.service';
import { actorOf, type RequestWithUser } from './flow-controller.helper';

const perm = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_CASHFLOW,
  action,
});
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_CASHFLOW',
    actionType,
    entityType: 'CASHFLOW_VOUCHER_GARAGE',
  });

/**
 * Lệnh ghi phiếu thu chi garage v2. Mỗi lệnh ghi phiếu và phân bổ công nợ trong một transaction.
 * Trả `FlowResult`, bắt buộc header `Idempotency-Key`; lỗi luật nhập phiếu là 400 `{ message, issues }`.
 * `managementVoucherId` gắn hoặc bỏ dòng sao kê, sổ quỹ trong cùng lệnh; cần thêm quyền nguồn của dòng.
 * `note` khi tạo và sửa là ghi chú của phiếu; khi đổi trạng thái và hủy là lý do.
 */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/vouchers')
export class CashflowVoucherCommandsController {
  constructor(
    private readonly flow: GarageDebtsFlowService,
    private readonly lines: GarageManagementCandidatesService,
  ) {}

  @RequirePermissions(perm(ErpAction.CREATE))
  @audit('CREATE')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Tạo phiếu thu chi' })
  @Post()
  async create(
    @Body() dto: CreateCashflowVoucherGarageDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    const { dryRun, ...input } = dto;
    const meta = toFlowMeta({ dryRun }, key, actorOf(req));
    await this.lines.assertCanSave(
      actorOf(req) ?? '',
      branchId,
      null,
      dto.managementVoucherId,
    );
    return this.flow.recordVoucher(branchId, input, meta);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPDATE')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Sửa phiếu (đảo và áp lại phân bổ nếu đã thu chi)' })
  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCashflowVoucherGarageDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    const { dryRun, ...input } = dto;
    const meta = toFlowMeta({ dryRun }, key, actorOf(req));
    await this.lines.assertCanSave(
      actorOf(req) ?? '',
      branchId,
      id,
      dto.managementVoucherId,
    );
    return this.flow.updateVoucher(branchId, id, input, meta);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('STATUS_CHANGE')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Duyệt hoặc xác nhận đã thu chi' })
  @Post(':id/status')
  changeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeVoucherStatusDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.flow.changeVoucherStatus(
      branchId,
      id,
      dto.status,
      toFlowMeta(dto, key, actorOf(req)),
    );
  }

  @RequirePermissions(perm(ErpAction.DELETE))
  @audit('CANCEL')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Hủy phiếu (đảo phân bổ, không xóa cứng)' })
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FlowCommandDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.flow.changeVoucherStatus(
      branchId,
      id,
      'CANCELLED',
      toFlowMeta(dto, key, actorOf(req)),
    );
  }
}
