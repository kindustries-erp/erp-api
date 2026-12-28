import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction } from '@/v2/core/platform/rbac';
import {
  CreateAssetCountDto,
  SaveCountLinesDto,
} from '../dto/asset-movement.dto';
import { AssetCountService } from '../services/asset-count.service';
import {
  actorOf,
  auditAssets,
  canAssets,
  type RequestWithUser,
} from './controller.helpers';

/** Kiểm kê tài sản theo chi nhánh. */
@ApiTags('fixed_assets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@BranchScoped({ record: { table: 'fixed_asset_counts_finance' } })
@Controller('api/v2/fixed-assets-finance/counts')
export class AssetCountsController {
  constructor(private readonly service: AssetCountService) {}

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách phiếu kiểm kê' })
  @Get()
  list(@CurrentBranchId() branchId?: string) {
    return this.service.list(branchId);
  }

  @RequirePermissions(canAssets(ErpAction.READ))
  @ApiOperation({ summary: 'Chi tiết phiếu kiểm kê' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions(canAssets(ErpAction.CREATE))
  @AuditLog(auditAssets('CREATE_COUNT'))
  @ApiOperation({ summary: 'Mở phiếu kiểm kê' })
  @Post()
  create(
    @Body() dto: CreateAssetCountDto,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.service.create(dto, branchId, actorOf(req));
  }

  @RequirePermissions(canAssets(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Ghi kết quả kiểm' })
  @Patch(':id/lines')
  saveLines(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveCountLinesDto,
  ) {
    return this.service.saveLines(id, dto);
  }

  @RequirePermissions(canAssets(ErpAction.UPDATE))
  @AuditLog(auditAssets('CLOSE_COUNT'))
  @ApiOperation({ summary: 'Chốt phiếu kiểm kê' })
  @Post(':id/close')
  close(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.service.close(id, actorOf(req));
  }

  @RequirePermissions(canAssets(ErpAction.DELETE))
  @AuditLog(auditAssets('DELETE_COUNT'))
  @ApiOperation({ summary: 'Xóa phiếu kiểm kê chưa chốt' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
