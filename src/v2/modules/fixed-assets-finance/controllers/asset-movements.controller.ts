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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ReasonDto } from '@/v2/core/engines/approval/reason.dto';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import { QueryAssetMovementDto } from '../dto/asset-movement.dto';
import { AssetMovementQueryService } from '../services/asset-movement-query.service';
import { AssetMovementService } from '../services/asset-movement.service';
import {
  actorOf,
  auditAssets,
  canAssets,
  type RequestWithUser,
} from './controller.helpers';

/** Phiếu biến động đã lập. Lập phiếu ở `assets/:id/movements`. */
@ApiTags('fixed_assets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({ record: { table: 'fixed_asset_movements_finance' } })
@Controller('api/v2/fixed-assets-finance/movements')
export class AssetMovementsController {
  constructor(
    private readonly query: AssetMovementQueryService,
    private readonly service: AssetMovementService,
  ) {}

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách phiếu biến động' })
  @Get()
  list(
    @Query() query: QueryAssetMovementDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.query.list(query, branchId);
  }

  @RequirePermissions(canAssets(ErpAction.APPROVE))
  @AuditLog(auditAssets('CANCEL_MOVEMENT'))
  @ApiOperation({ summary: 'Hủy phiếu mới nhất của tài sản, bắt buộc lý do' })
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.cancel(id, dto.reason, actorOf(req));
  }
}
