import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { ErpResource, ErpAction } from '@/v2/core/platform/rbac';
import { AuditLogsService } from './audit-logs.service';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';

@ApiTags('AuditLogs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @RequirePermissions({
    resource: ErpResource.ACTIVITY_LOGS,
    action: ErpAction.READ,
  })
  @Get()
  findAll(@Query() query: AuditLogQueryDto) {
    return this.auditLogsService.findAll(query);
  }

  @RequirePermissions({
    resource: ErpResource.ACTIVITY_LOGS,
    action: ErpAction.READ,
  })
  @Get('payment-vouchers/:id/timeline')
  getPaymentVoucherTimeline(@Param('id') id: string) {
    return this.auditLogsService.getPaymentVoucherTimeline(id);
  }
}
