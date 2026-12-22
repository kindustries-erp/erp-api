import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { StartCaseSyncDto } from '../dto/case-sync.dto';
import { CaseSyncService } from '../services/case-sync.service';

const perm = (action: ErpAction) => ({ resource: ErpResource.GARAGE, action });
const SYNC_AUDIT = {
  module: 'cases-garage',
  actionType: 'SYNC_KGARA',
  entityType: 'GARAGE_CASE',
};

/**
 * @deprecated KGara đã ngừng (2026-12-20, KINDU-5634): `POST` đồng bộ trả 410 khi cờ tắt.
 *
 * Đồng bộ KGara cho vụ việc garage (cùng quyền với màn V1).
 */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageSyncController {
  constructor(private readonly sync: CaseSyncService) {}

  @RequirePermissions(perm(ErpAction.CREATE))
  @AuditLog(SYNC_AUDIT)
  @ApiOperation({
    summary: 'Chạy nền đồng bộ KGara mọi chi nhánh (409 nếu đang chạy)',
  })
  @Post('sync')
  start(@Body() dto: StartCaseSyncDto) {
    return this.sync.start(dto);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Trạng thái lượt đồng bộ mọi chi nhánh' })
  @Get('sync/status')
  status() {
    return this.sync.status();
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @AuditLog(SYNC_AUDIT)
  @ApiOperation({ summary: 'Đồng bộ lại chi tiết một vụ việc từ KGara' })
  @Post(':id/sync')
  syncCase(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.sync.syncCase(branchId, id);
  }
}
