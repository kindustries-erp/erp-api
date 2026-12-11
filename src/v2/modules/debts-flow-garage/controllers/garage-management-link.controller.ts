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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/audit-core/decorators/audit-log.decorator';
import { ErpBranchId } from '@/v2/core/branches-core';
import { ErpAction, ErpResource } from '@/v2/core/rbac-core';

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
 * không đổi số tiền, phân bổ nợ hay cấn trừ hóa đơn.
 */
@ApiTags('cashflow-vouchers-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-vouchers-garage')
export class GarageManagementLinkController {
  constructor(private readonly links: GarageVoucherManagementLinkService) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.UPDATE,
  })
  @audit('MANAGEMENT_LINK')
  @ApiOperation({ summary: 'Gắn phiếu vào dòng sao kê / sổ quỹ' })
  @Post(':id/management-link')
  link(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LinkGarageManagementDto,
    @ErpBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.links.link(branchId, id, dto.managementVoucherId, actorOf(req));
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_CASHFLOW,
    action: ErpAction.UPDATE,
  })
  @audit('MANAGEMENT_UNLINK')
  @ApiOperation({ summary: 'Gỡ phiếu khỏi dòng sao kê / sổ quỹ' })
  @Delete(':id/management-link')
  unlink(
    @Param('id', ParseUUIDPipe) id: string,
    @ErpBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.links.unlink(branchId, id, actorOf(req));
  }
}
