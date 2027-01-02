import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction } from '@/v2/core/platform/rbac';
import { ApproveSettingDto, SaveSettingDto } from '../dto/payroll-setting.dto';
import { PayrollSettingService } from '../services/payroll-setting.service';
import {
  actorIdOf,
  canPayroll,
  type RequestWithUser,
} from './controller.helpers';

const audit = (actionType: string) => ({
  module: 'PAYROLL',
  actionType,
  entityType: 'PAYROLL_SETTING',
});

/**
 * Mức pháp định dùng chung toàn công ty. Tài khoản giới hạn chi nhánh chỉ xem được;
 * sửa và duyệt không gắn `@BranchScoped` nên guard từ chối họ.
 */
@ApiTags('payroll')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/payroll-finance/settings')
export class PayrollSettingsController {
  constructor(private readonly settings: PayrollSettingService) {}

  @BranchScoped()
  @RequirePermissions(canPayroll(ErpAction.READ))
  @ApiOperation({ summary: 'Các bộ mức pháp định theo tháng hiệu lực' })
  @Get()
  list() {
    return this.settings.list();
  }

  @RequirePermissions(canPayroll(ErpAction.UPDATE))
  @AuditLog(audit('SAVE_SETTING'))
  @ApiOperation({ summary: 'Thêm hoặc sửa bộ mức; sửa xong phải duyệt lại' })
  @Put()
  save(@Body() dto: SaveSettingDto, @Req() req: RequestWithUser) {
    return this.settings.save(
      dto.effectiveFrom,
      dto.rules,
      dto.note ?? null,
      actorIdOf(req),
    );
  }

  @RequirePermissions(canPayroll(ErpAction.APPROVE))
  @AuditLog(audit('APPROVE_SETTING'))
  @ApiOperation({ summary: 'Duyệt bộ mức để được chốt lương' })
  @Post(':id/approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveSettingDto,
    @Req() req: RequestWithUser,
  ) {
    return this.settings.approve(id, dto.updatedAt, actorIdOf(req));
  }
}
