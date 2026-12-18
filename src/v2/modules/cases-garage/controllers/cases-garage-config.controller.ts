import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CaseConfigQueryService } from '../services/case-config-query.service';

/** Cấu hình riêng của vụ việc garage. Khai báo TRƯỚC `CasesGarageController` để không bị `GET :id` nuốt. */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageConfigController {
  constructor(private readonly config: CaseConfigQueryService) {}

  @RequirePermissions({ resource: ErpResource.GARAGE, action: ErpAction.READ })
  @ApiOperation({ summary: 'Phân loại và thuộc tính tùy chỉnh của vụ việc' })
  @Get('config-options')
  configOptions() {
    return this.config.configOptions();
  }
}
