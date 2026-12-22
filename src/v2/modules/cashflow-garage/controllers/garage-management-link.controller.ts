import {
  Body,
  Controller,
  Delete,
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

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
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

import { LinkGarageManagementDto } from '../dto/garage-management-link.dto';
import { GarageVoucherManagementLinkService } from '../services/garage-voucher-management-link.service';
import { actorOf, type RequestWithUser } from './flow-controller.helper';

const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_CASHFLOW',
    actionType,
    entityType: 'CASHFLOW_VOUCHER_GARAGE',
  });

/**
 * Gắn / gỡ phiếu thu chi garage ↔ dòng tiền V2 (sao kê NH, sổ quỹ). Chỉ đổi liên kết bằng chứng tiền,
 * không đổi số tiền, phân bổ nợ hay cấn trừ hóa đơn. Cả hai bắt buộc `Idempotency-Key`, trả `FlowResult`.
 */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/vouchers')
export class GarageManagementLinkController {
  constructor(private readonly links: GarageVoucherManagementLinkService) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.UPDATE,
  })
  @audit('MANAGEMENT_LINK')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Gắn phiếu vào dòng sao kê / sổ quỹ' })
  @Post(':id/management-link')
  link(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LinkGarageManagementDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.links.link(
      branchId,
      id,
      dto.managementVoucherId,
      toFlowMeta(dto, key, actorOf(req)),
    );
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.UPDATE,
  })
  @audit('MANAGEMENT_UNLINK')
  @ApiHeader(IDEMPOTENCY_KEY_HEADER)
  @ApiOperation({ summary: 'Gỡ phiếu khỏi dòng sao kê / sổ quỹ' })
  @Delete(':id/management-link')
  unlink(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FlowCommandDto,
    @IdempotencyKey() key: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.links.unlink(branchId, id, toFlowMeta(dto, key, actorOf(req)));
  }
}
